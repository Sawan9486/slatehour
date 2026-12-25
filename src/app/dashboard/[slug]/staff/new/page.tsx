import StaffEditPage from "../[id]/page";

export { metadata } from "../[id]/page";

type Props = { params: Promise<{ slug: string }> };

/** `/staff/new`: the edit page with nobody yet, or the upgrade prompt on a full plan. */
export default async function NewStaffPage({ params }: Props) {
  const { slug } = await params;
  return StaffEditPage({ params: Promise.resolve({ slug, id: "new" }) });
}
