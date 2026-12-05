-- Numer paczki: każde przyjęcie wypranego prania na magazyn dostaje kolejny numer.
CREATE SEQUENCE "LaundryPackageNo";
ALTER TABLE "LaundryStockMove" ADD COLUMN "packageNo" INTEGER;
CREATE UNIQUE INDEX "LaundryStockMove_packageNo_key" ON "LaundryStockMove"("packageNo");

-- dotychczasowe przyjęcia dostają numery według daty
UPDATE "LaundryStockMove" m SET "packageNo" = s.n
FROM (SELECT "id", row_number() OVER (ORDER BY "createdAt", "id") AS n FROM "LaundryStockMove" WHERE "kind" = 'WASHED') s
WHERE m."id" = s."id";
SELECT setval('"LaundryPackageNo"', COALESCE((SELECT MAX("packageNo") FROM "LaundryStockMove"), 0) + 1, false);
