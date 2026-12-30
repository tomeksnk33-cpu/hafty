-- Konta tylko do STREET AUTONOMY: właściciel, pracownik i wykonawca.
CREATE TYPE "StreetRole" AS ENUM ('OWNER', 'WORKER', 'CONTRACTOR');

ALTER TABLE "User" ADD COLUMN "streetRole" "StreetRole";

-- Realizacja zlecenia: każdy rozmiar osobno, do tego uwagi z produkcji.
ALTER TABLE "StreetOrderLine" ADD COLUMN "doneAt" TIMESTAMP(3), ADD COLUMN "doneBy" TEXT;

ALTER TABLE "StreetOrder" ADD COLUMN "workNotes" TEXT, ADD COLUMN "workNotesBy" TEXT, ADD COLUMN "workNotesAt" TIMESTAMP(3);
