import {
  Injectable,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';

// Section 2.3: blocks every request from a user whose mustChangePassword
// flag is set, except POST /auth/change-password (@AllowBeforeAccountSetup())
// and anything already @Public() (login/register themselves) - enforces
// "nothing else is reachable until they set a new one" server-side, not
// just via a frontend redirect a caller could bypass by hitting the API
// directly. Same structure as TenantStatusGuard, registered right after it.
@Injectable()
export class MustChangePasswordGuard implements CanActivate {
  constructor(private reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>('isPublic', [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const isAllowed = this.reflector.getAllAndOverride<boolean>(
      'allowBeforeAccountSetup',
      [context.getHandler(), context.getClass()],
    );
    if (isAllowed) return true;

    const request = context.switchToHttp().getRequest();
    const user = request.user;
    if (!user) return true;

    if (user.mustChangePassword) {
      throw new ForbiddenException(
        'You must change your password before continuing.',
      );
    }

    return true;
  }
}
