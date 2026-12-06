-- Pralnia Sanok: wiele liczników każdego rodzaju, z zaznaczeniem „do pralni”.
CREATE TABLE "SanokMeterDevice" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "SanokMeter" NOT NULL,
    "forLaundry" BOOLEAN NOT NULL DEFAULT true,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SanokMeterDevice_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "SanokMeterDevice_name_key" ON "SanokMeterDevice"("name");

-- dotychczasowe odczyty (jeden licznik na rodzaj) trafiają do liczników „Gaz 1”, „Woda 1”, „Prąd 1”
INSERT INTO "SanokMeterDevice" ("id", "name", "kind")
SELECT 'licznik-' || lower(k::text), CASE k WHEN 'GAS' THEN 'Gaz 1' WHEN 'WATER' THEN 'Woda 1' ELSE 'Prąd 1' END, k
FROM (SELECT DISTINCT "meter" AS k FROM "SanokMeterReading") d;

ALTER TABLE "SanokMeterReading" ADD COLUMN "meterId" TEXT;
UPDATE "SanokMeterReading" SET "meterId" = 'licznik-' || lower("meter"::text);
ALTER TABLE "SanokMeterReading" ALTER COLUMN "meterId" SET NOT NULL;

DROP INDEX "SanokMeterReading_meter_date_idx";
ALTER TABLE "SanokMeterReading" DROP COLUMN "meter";
CREATE INDEX "SanokMeterReading_meterId_date_idx" ON "SanokMeterReading"("meterId", "date");
ALTER TABLE "SanokMeterReading" ADD CONSTRAINT "SanokMeterReading_meterId_fkey" FOREIGN KEY ("meterId") REFERENCES "SanokMeterDevice"("id") ON DELETE CASCADE ON UPDATE CASCADE;
