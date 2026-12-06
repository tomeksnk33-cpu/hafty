-- Dostęp do aplikacji „Pralnia Sanok”.
ALTER TABLE "User" ADD COLUMN "canUseLaundrySanok" BOOLEAN NOT NULL DEFAULT false;
