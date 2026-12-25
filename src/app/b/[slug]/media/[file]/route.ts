// An uploaded logo or cover, as an image only (PRD F17.1; lib/uploads/tenant-images.ts).
import { env } from "@/env";
import { getTenantBySlug } from "@/lib/tenancy/resolve-tenant";
import { uploadStorage } from "@/lib/uploads/storage";
import { imageHeaders, openImage } from "@/lib/uploads/tenant-images";

type Props = { params: Promise<{ slug: string; file: string }> };

export async function GET(_request: Request, { params }: Props) {
  const { slug, file } = await params;
  const tenant = await getTenantBySlug(slug);
  const image = tenant ? await openImage(uploadStorage(env), tenant, file) : null;
  if (!image) return new Response("Not found", { status: 404 });
  return new Response(image.bytes, { headers: imageHeaders(image.type) });
}
