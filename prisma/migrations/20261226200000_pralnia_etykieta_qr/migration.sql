-- Opcja administratora: kod QR z numerem paczki na etykiecie.
ALTER TABLE "LaundrySettings" ADD COLUMN "labelQr" BOOLEAN NOT NULL DEFAULT false;
