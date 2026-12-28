import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // PDF zlecenia produkcyjnego: pdfkit czyta własne pliki z dysku, a czcionki z
  // polskimi znakami trzeba dołączyć do funkcji na Vercelu.
  serverExternalPackages: ["pdfkit"],
  outputFileTracingIncludes: { "/street-autonomy/**": ["./assets/fonts/**/*"] },
  // Trasa pralni i rejestrator czasu pracy to statyczne aplikacje w public/.
  // Logowanie sprawdza proxy.ts tak samo jak dla reszty stron.
  async rewrites() {
    return [
      { source: "/pralnia", destination: "/pralnia/index.html" },
      { source: "/rejestrator", destination: "/rejestrator/index.html" },
      { source: "/obecnosc", destination: "/obecnosc/index.html" },
      // Instrukcja stanowiska dotykowego (przycisk wyłączania komputera), bez logowania.
      { source: "/kiosk", destination: "/kiosk/index.html" },
    ];
  },
  // Modele rozpoznawania twarzy (~7 MB) zmieniają się tylko z nową wersją aplikacji.
  async headers() {
    const week = [{ key: "Cache-Control", value: "private, max-age=604800" }];
    return [
      { source: "/rejestrator/model/:file*", headers: week },
      { source: "/rejestrator/face-api.js", headers: week },
    ];
  },
  images: {
    // next/image pokazuje tylko wgrane pliki z /pliki, a te są za logowaniem:
    // optymalizator Vercela nie ma ciasteczka, więc by ich nie pobrał. Zdjęcia
    // i tak zmniejsza przeglądarka przed wysłaniem.
    unoptimized: true,
  },
};

export default nextConfig;
