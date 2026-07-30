import BusinessDetailClient from "@/components/BusinessDetailClient";

export default async function BusinessDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <BusinessDetailClient tenantId={id} />;
}
