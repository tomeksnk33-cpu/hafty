-- Dostęp do aplikacji „STREET AUTONOMY”.
ALTER TABLE "User" ADD COLUMN "canUseStreetAutonomy" BOOLEAN NOT NULL DEFAULT false;
