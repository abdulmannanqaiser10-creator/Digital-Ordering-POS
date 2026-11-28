import { redirect } from "next/navigation";

type Props = { params: Promise<{ slug: string; table: string }> };

export default async function RewardsRedirectPage({ params }: Props) {
  const { slug, table } = await params;
  redirect(`/r/${encodeURIComponent(slug)}/t/${table}`);
}