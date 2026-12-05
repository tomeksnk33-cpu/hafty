-- Pościel z podziałem na poszwy duże i małe (zaznaczane przy kliencie).
ALTER TABLE "LaundryCatalogEntry" ADD COLUMN "splitCovers" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "LaundryStockMove" ADD COLUMN "coversBig" INTEGER;
ALTER TABLE "LaundryStockMove" ADD COLUMN "coversSmall" INTEGER;
