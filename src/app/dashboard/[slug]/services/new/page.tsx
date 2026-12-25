import ServiceEditPage from "../[id]/page";

export { metadata } from "../[id]/page";

type Props = { params: Promise<{ slug: string }> };

/** `/services/new`: the edit page with no service yet. */
export default async function NewServicePage({ params }: Props) {
  const { slug } = await params;
  return ServiceEditPage({ params: Promise.resolve({ slug, id: "new" }) });
}
