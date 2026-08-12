import {
  Injectable,
  UnauthorizedException,
  ConflictException,
  BadRequestException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../prisma/prisma.service';
import { AccountingService } from '../accounting/accounting.service';
import { createClient, isAuthRetryableFetchError } from '@supabase/supabase-js';

const TRIAL_LENGTH_DAYS = 30;

@Injectable()
export class AuthService {
  private supabase = createClient(
    process.env.SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_KEY!,
  );

  constructor(
    private prisma: PrismaService,
    private jwtService: JwtService,
    private accountingService: AccountingService,
  ) {}

  async login(email: string, password: string) {
    const { data, error } = await this.supabase.auth.signInWithPassword({
      email,
      password,
    });

    if (error) {
      // A network/connectivity failure reaching Supabase (DNS, connect
      // timeout, a 5xx from Supabase itself) surfaces here as an error too -
      // the auth-js SDK wraps exactly that case in AuthRetryableFetchError,
      // distinct from a genuine bad-credentials response. Conflating the two
      // into the same "Invalid email or password" message hides a real
      // infra problem as a credentials problem - same instinct as the
      // earlier port-leak fix (don't leak infra detail to the user), just
      // pointed the other way: don't blame the user's password for
      // something that isn't their password's fault either.
      if (isAuthRetryableFetchError(error)) {
        throw new ServiceUnavailableException(
          'Service temporarily unavailable, please try again.',
        );
      }
      throw new UnauthorizedException('Invalid email or password');
    }
    if (!data.user) {
      throw new UnauthorizedException('Invalid email or password');
    }

    const user = await this.prisma.user.findUnique({
      where: { authId: data.user.id },
      include: { tenant: true },
    });

    if (!user) {
      throw new UnauthorizedException('User not found');
    }

    if (!user.isActive) {
      throw new UnauthorizedException('This account has been deactivated');
    }

    // Section 2 (Ex-Staff): a deleted staff member's login must stop
    // working too, not just disappear from the Staff list - same pattern
    // as the isActive check just above.
    if (user.deletedAt) {
      throw new UnauthorizedException('This account no longer exists');
    }

    // Section 6.5: a paid/granted access period that has quietly run past its
    // subscriptionEnd is treated exactly like a fresh signup - flipped back
    // to PENDING so the tenant is blocked by the same, already-tested
    // PENDING-login path (see login/page.tsx's tenantStatus check) instead
    // of silently continuing to work. This is a lazy, login-time check
    // (matching how this codebase already has no cron/scheduler
    // infrastructure - see CLAUDE.md's "no offline mode" ethos - CSV import
    // is the only background job) rather than a live per-request guard.
    // Trial tenants are unaffected: trialEndsAt is a separate field and this
    // only fires when subscriptionEnd (only ever set by grantAccess()) is
    // both present and in the past.
    if (
      user.tenant &&
      user.tenant.status === 'ACTIVE' &&
      user.tenant.subscriptionEnd &&
      user.tenant.subscriptionEnd < new Date()
    ) {
      await this.prisma.tenant.update({
        where: { id: user.tenant.id },
        data: { status: 'PENDING' },
      });
      user.tenant.status = 'PENDING';
    }

    const payload = {
      sub: user.id,
      email: user.email,
      role: user.role,
      tenantId: user.tenantId,
    };

    return {
      accessToken: this.jwtService.sign(payload),
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        tenantId: user.tenantId,
        tenantStatus: user.tenant?.status,
        branchId: user.branchId,
        // Null for SUPER_ADMIN (no tenant of their own); every other role gets their
        // tenant's ISO 4217 code so the frontend can format money without another call.
        currency: user.tenant?.currency ?? null,
        // Drives which optional-feature UI (loyalty, gift cards, cheques, promotions)
        // the frontend even renders - the backend guard is the real enforcement, this
        // just avoids showing a cashier a button that would 403.
        enabledFeatures: user.tenant?.enabledFeatures ?? null,
        // Section 6.1: non-null only for a tenant that signed up via the
        // self-service trial path (null for "Request full access" and for
        // SUPER_ADMIN). Lets the frontend show the Accounting/CSV-import
        // upgrade-prompt gate without a separate call.
        trialEndsAt: user.tenant?.trialEndsAt ?? null,
        // Section 6.4: lets the Owner Dashboard's trial-status banner show
        // "awaiting approval" instead of a live "Request Upgrade" button
        // without a separate call. Null once 6.5's grantAccess() fulfils
        // the request (it clears this field).
        upgradeRequestedAt: user.tenant?.upgradeRequestedAt ?? null,
        // Section 6.7: non-null only once a real access period has been
        // granted (Section 6.5's grantAccess()) - lets the Owner Dashboard
        // show a "Paid" countdown/renewal banner distinct from the trial
        // one above (a tenant is on exactly one track at a time - grantAccess()
        // always clears trialEndsAt in the same write that sets this).
        subscriptionEnd: user.tenant?.subscriptionEnd ?? null,
        // Section 2.3: true only for accounts created via the manual-
        // credential (generated Staff ID) path - the frontend redirects
        // straight to /change-password instead of their normal dashboard
        // when this is set, and MustChangePasswordGuard enforces the same
        // thing server-side on every other request.
        mustChangePassword: user.mustChangePassword,
      },
    };
  }

  // Step-up re-verification for a privileged action already authenticated by the
  // caller's JWT (e.g. voiding an order) - proves the person acting right now still
  // knows the password, rather than trusting a token that could be left open at an
  // unattended till. Backend-enforced: it re-checks with Supabase directly, so a
  // caller can't just skip a frontend prompt and post the void anyway.
  async verifyPassword(email: string, password: string): Promise<boolean> {
    const { error, data } = await this.supabase.auth.signInWithPassword({
      email,
      password,
    });
    // Same distinction as login() above - a network/connectivity failure
    // reaching Supabase isn't "wrong password," it's infra, and neither
    // caller (order-void step-up, change-password's current-password
    // check) wraps this call in a try/catch, so throwing here propagates
    // cleanly as a 503 instead of being folded into their own "incorrect
    // password" BadRequestException.
    if (error && isAuthRetryableFetchError(error)) {
      throw new ServiceUnavailableException(
        'Service temporarily unavailable, please try again.',
      );
    }
    return !error && !!data.user;
  }

  // Section 5.1: shared step-up building block, used across every
  // Manager-approval-required endpoint (order CREDIT/gift-card/loyalty,
  // standalone credit-sale, standalone gift-card/loyalty redeem, loyalty
  // earn, quotation convert) instead of each one duplicating its own
  // verify-password + approver-lookup + role-check block. Deliberately a
  // plain service method, not a NestJS Guard - whether step-up is even
  // required varies per call site on business-logic conditions a guard
  // can't see (e.g. "only if paymentMethod is CREDIT"), so the decision to
  // call this at all stays with each controller/service; this only does the
  // actual verification once it's been decided one is needed. Returns the
  // approving user so a caller that wants to log/attribute the approval can.
  // Section 5.2: approverLabel is a trailing optional param, defaulting to
  // 'Manager' - this preserves 5.1's exact existing message text (already
  // shipped, already tested) for every call site that doesn't pass it, while
  // letting requireStepUpForManager below get accurate "Admin approval..."
  // wording for the Manager->Admin tier instead of a misleading "Manager
  // approval failed" when it's actually an Admin's credentials being checked.
  async verifyStepUpApproval(
    tenantId: string,
    approverEmail: string,
    approverPassword: string,
    requiredRoles: string[],
    approverLabel: string = 'Manager',
  ) {
    const credentialsValid = await this.verifyPassword(
      approverEmail,
      approverPassword,
    );
    if (!credentialsValid) {
      throw new BadRequestException(
        `${approverLabel} approval failed - incorrect email or password.`,
      );
    }
    const approver = await this.prisma.user.findFirst({
      where: { tenantId, email: approverEmail, isActive: true },
    });
    if (!approver || !requiredRoles.includes(approver.role)) {
      throw new BadRequestException(
        `${approverLabel} approval failed - that account is not an active ${requiredRoles.join(' or ').toLowerCase()} for this business.`,
      );
    }
    return approver;
  }

  // Section 5.1: the other half - decides *whether* a CASHIER caller needs
  // to supply step-up at all (every other role sails through untouched),
  // then delegates the actual check to verifyStepUpApproval above. One call
  // at the top of each gated controller method instead of the same
  // if/throw/verify block copy-pasted five times.
  async requireStepUpForCashier(
    callerRole: string,
    tenantId: string,
    managerStepUp: { email?: string; password?: string } | undefined,
  ): Promise<void> {
    if (callerRole !== 'CASHIER') return;
    if (!managerStepUp?.email || !managerStepUp?.password) {
      throw new BadRequestException(
        'Manager approval is required for this action.',
      );
    }
    await this.verifyStepUpApproval(
      tenantId,
      managerStepUp.email,
      managerStepUp.password,
      ['MANAGER', 'ADMIN'],
    );
  }

  // Section 5.2: the Manager->Admin tier - same shape as
  // requireStepUpForCashier above (deliberately a sibling, not a rewrite of
  // it, since that one's already shipped and tested), triggering on MANAGER
  // instead of CASHIER and requiring ADMIN specifically rather than
  // MANAGER-or-ADMIN. Reuses the exact same verifyStepUpApproval core -
  // confirms the mechanism from 5.1 extends to a new tier with zero
  // duplicated verification logic, just a different trigger role and
  // required-approver set.
  async requireStepUpForManager(
    callerRole: string,
    tenantId: string,
    adminStepUp: { email?: string; password?: string } | undefined,
  ): Promise<void> {
    if (callerRole !== 'MANAGER') return;
    if (!adminStepUp?.email || !adminStepUp?.password) {
      throw new BadRequestException(
        'Admin approval is required for this action.',
      );
    }
    await this.verifyStepUpApproval(
      tenantId,
      adminStepUp.email,
      adminStepUp.password,
      ['ADMIN'],
      'Admin',
    );
  }

  // UI-MED-09 / LOW-02: self-service password change. Requires the current
  // password (verified the same way step-up auth does above - never trusts
  // that a valid JWT alone means "this is really them" for a credential
  // change) and enforces the same complexity floor as registration.
  async changePassword(
    userId: string,
    currentPassword: string,
    newPassword: string,
  ) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new UnauthorizedException();

    const currentValid = await this.verifyPassword(user.email, currentPassword);
    if (!currentValid) {
      throw new BadRequestException('Current password is incorrect');
    }

    const policyError = passwordPolicyError(newPassword);
    if (policyError) throw new BadRequestException(policyError);

    const { error } = await this.supabase.auth.admin.updateUserById(
      user.authId,
      {
        password: newPassword,
      },
    );
    if (error) {
      throw new BadRequestException(
        error.message || 'Could not update the password',
      );
    }

    // Section 2.3: clears the forced-change flag on success, whether it was
    // ever set or not (a no-op update for everyone else) - without this, a
    // staff member who changed their temp password would stay stuck in the
    // redirect loop forever.
    if (user.mustChangePassword) {
      await this.prisma.user.update({
        where: { id: userId },
        data: { mustChangePassword: false },
      });
    }

    return { success: true };
  }

  // MED-06: verifies a Cloudflare Turnstile response token server-side via
  // Cloudflare's siteverify API. Never trust a client-side "I solved it"
  // claim - the frontend widget only produces a token, this is what
  // actually checks it.
  // Bug fix: this used to catch a fetch failure here and return false,
  // which register() then reported as "CAPTCHA verification failed" - the
  // exact same "genuine rejection" message as an actually-invalid token.
  // A network blip reaching Cloudflare (the same class of transient DNS/
  // connectivity issue this dev environment hit twice tonight already,
  // against Supabase and Upstash) got told to the user as if their CAPTCHA
  // was wrong, which it never was. No longer catches here - register()
  // below now distinguishes the two, same principle as the login()/
  // verifyPassword() fix from earlier tonight (isAuthRetryableFetchError).
  private async verifyCaptchaToken(token: string): Promise<boolean> {
    const secret = process.env.TURNSTILE_SECRET_KEY;
    if (!secret) return false;

    const res = await fetch(
      'https://challenges.cloudflare.com/turnstile/v0/siteverify',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ secret, response: token }),
      },
    );
    const data = (await res.json()) as { success: boolean };
    return data.success === true;
  }

  async register(
    businessName: string,
    subdomain: string,
    ownerName: string,
    email: string,
    password: string,
    currency?: string,
    captchaToken?: string,
    // Section 6.1: defaults to 'FULL_ACCESS' (byte-for-byte today's
    // behavior) so any caller that doesn't pass this yet - e.g.
    // scripts/test-void-orders-e2e.ts - is unaffected. 'TRIAL' is the new
    // self-service instant-start path.
    signupType: 'TRIAL' | 'FULL_ACCESS' = 'FULL_ACCESS',
  ) {
    // Required and verified for real in production. In development, verified
    // only when a token is actually supplied - the real browser flow (via the
    // Turnstile widget now on /register) still gets fully exercised, but
    // scripts/test-void-orders-e2e.ts's direct call to this endpoint (which
    // predates this feature and can't feasibly obtain a real Cloudflare token
    // headlessly) isn't broken by it. NODE_ENV is checked on the server, so
    // this can't be bypassed by a caller just omitting the field in prod.
    const isProduction = process.env.NODE_ENV === 'production';
    if (isProduction && !captchaToken) {
      throw new BadRequestException('CAPTCHA verification is required.');
    }
    if (captchaToken || isProduction) {
      let captchaOk: boolean;
      try {
        captchaOk = await this.verifyCaptchaToken(captchaToken ?? '');
      } catch {
        // Cloudflare unreachable, not "you failed the CAPTCHA" - don't
        // blame the user's browser action for an infra hiccup.
        throw new ServiceUnavailableException(
          'Service temporarily unavailable, please try again.',
        );
      }
      if (!captchaOk) {
        throw new BadRequestException(
          'CAPTCHA verification failed. Please try again.',
        );
      }
    }

    // LOW-02: same policy as self-service password change - see
    // passwordPolicyError at the bottom of this file.
    const policyError = passwordPolicyError(password);
    if (policyError) throw new BadRequestException(policyError);

    const existingTenant = await this.prisma.tenant.findUnique({
      where: { subdomain },
    });

    if (existingTenant) {
      throw new ConflictException('Subdomain already taken');
    }

    const { data, error } = await this.supabase.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
    });

    if (error || !data.user) {
      throw new ConflictException('Email already registered');
    }

    const code = currency?.trim().toUpperCase();
    const known = (Intl as any).supportedValuesOf?.('currency') as
      string[] | undefined;
    const validCurrency =
      code && (!known || known.includes(code)) ? code : 'USD';

    // Section 6.1: TRIAL skips the PENDING -> Super Admin approval gate
    // entirely and is usable immediately; FULL_ACCESS is exactly today's
    // existing behavior, unchanged.
    const isTrial = signupType === 'TRIAL';
    const trialEndsAt = isTrial
      ? new Date(Date.now() + TRIAL_LENGTH_DAYS * 24 * 60 * 60 * 1000)
      : undefined;

    const tenant = await this.prisma.tenant.create({
      data: {
        name: businessName,
        subdomain,
        status: isTrial ? 'ACTIVE' : 'PENDING',
        currency: validCurrency,
        trialEndsAt,
      },
    });

    const user = await this.prisma.user.create({
      data: {
        tenantId: tenant.id,
        email,
        name: ownerName,
        role: 'ADMIN',
        authId: data.user.id,
      },
    });

    if (isTrial) {
      // Normally only ever runs inside approveTenant() - a trial tenant
      // skips that entirely, so without this their first sale would fail
      // with no chart of accounts to post to at all.
      await this.accountingService.seedChartOfAccounts(tenant.id);
    }

    return {
      message: isTrial
        ? 'Your 30-day free trial has started. Sign in to get going.'
        : 'Registration successful. Your account is pending approval.',
      tenantId: tenant.id,
      userId: user.id,
    };
  }
}

// LOW-02: shared by registration and self-service password change so the
// two paths can't drift - min 8 chars (registration's existing floor) plus
// at least one letter and one number. Deliberately not requiring a symbol
// too - a cashier's password shouldn't need to clear a bar stricter than
// most banking apps for a till login.
export function passwordPolicyError(password: string): string | null {
  if (password.length < 8) return 'Password must be at least 8 characters';
  if (!/[a-zA-Z]/.test(password))
    return 'Password must include at least one letter';
  if (!/[0-9]/.test(password))
    return 'Password must include at least one number';
  return null;
}
