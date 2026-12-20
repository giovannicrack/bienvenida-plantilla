import type { MetadataRoute } from "next";

// Nada se indexa: es una web privada (y quizás una sorpresa).
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: "*", disallow: "/" } };
}
