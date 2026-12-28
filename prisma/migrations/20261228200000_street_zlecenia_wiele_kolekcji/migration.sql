-- Zlecenie może łączyć modele z różnych kolekcji, więc nazwa kolekcji jest też przy każdym modelu.
ALTER TABLE "StreetOrderLine" ADD COLUMN "collectionName" TEXT NOT NULL DEFAULT '';

UPDATE "StreetOrderLine" SET "collectionName" = "StreetOrder"."collectionName"
FROM "StreetOrder" WHERE "StreetOrder"."id" = "StreetOrderLine"."orderId";
