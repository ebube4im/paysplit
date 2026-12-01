import { ApiReference } from "@scalar/nextjs-api-reference";

/** Interactive API docs (Scalar) with "Try it" using a Bearer token. */
export const GET = ApiReference({
  url: "/api/openapi.json",
  pageTitle: "PaySplit API",
});
