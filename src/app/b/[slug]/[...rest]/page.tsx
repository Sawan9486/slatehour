import { notFound } from "next/navigation";
import { connection } from "next/server";

// Any other address under a booking page: the 404, made for this request so its scripts carry the
// page's nonce (src/lib/security/csp.ts). The prebuilt 404 can't.
export default async function UnknownPage() {
  await connection();
  notFound();
}
