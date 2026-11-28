import { redirect } from "next/navigation";

type Props = { params: Promise<{ table: string }> };

export default async function RewardsRedirectPage({ params }: Props) {
  const { table } = await params;
  redirect(`/lex/t/${table}`);
}
