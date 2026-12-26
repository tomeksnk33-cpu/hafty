-- STREET AUTONOMY: modele, logo i kolekcje z wymiarami.

CREATE TABLE "StreetModel" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "pathname" TEXT NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StreetModel_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "StreetLogo" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "pathname" TEXT NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StreetLogo_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "StreetCollection" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StreetCollection_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "StreetCollectionItem" (
    "id" TEXT NOT NULL,
    "collectionId" TEXT NOT NULL,
    "modelId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StreetCollectionItem_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "StreetPlacement" (
    "id" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "logoId" TEXT NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "x" DOUBLE PRECISION NOT NULL,
    "y" DOUBLE PRECISION NOT NULL,
    "widthPct" DOUBLE PRECISION NOT NULL,
    "rotation" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "notes" TEXT,

    CONSTRAINT "StreetPlacement_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "StreetLogoSize" (
    "id" TEXT NOT NULL,
    "placementId" TEXT NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "size" TEXT,
    "widthCm" DOUBLE PRECISION NOT NULL,
    "heightCm" DOUBLE PRECISION NOT NULL,

    CONSTRAINT "StreetLogoSize_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "StreetDistance" (
    "id" TEXT NOT NULL,
    "placementId" TEXT NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "x" DOUBLE PRECISION NOT NULL,
    "y" DOUBLE PRECISION NOT NULL,
    "logoX" DOUBLE PRECISION NOT NULL,
    "logoY" DOUBLE PRECISION NOT NULL,
    "cm" DOUBLE PRECISION NOT NULL,
    "label" TEXT,

    CONSTRAINT "StreetDistance_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "StreetModel_name_idx" ON "StreetModel"("name");
CREATE INDEX "StreetLogo_name_idx" ON "StreetLogo"("name");
CREATE INDEX "StreetCollection_createdAt_idx" ON "StreetCollection"("createdAt");
CREATE INDEX "StreetCollectionItem_collectionId_createdAt_idx" ON "StreetCollectionItem"("collectionId", "createdAt");
CREATE INDEX "StreetCollectionItem_modelId_idx" ON "StreetCollectionItem"("modelId");
CREATE INDEX "StreetPlacement_itemId_position_idx" ON "StreetPlacement"("itemId", "position");
CREATE INDEX "StreetPlacement_logoId_idx" ON "StreetPlacement"("logoId");
CREATE INDEX "StreetLogoSize_placementId_position_idx" ON "StreetLogoSize"("placementId", "position");
CREATE INDEX "StreetDistance_placementId_position_idx" ON "StreetDistance"("placementId", "position");

ALTER TABLE "StreetCollectionItem" ADD CONSTRAINT "StreetCollectionItem_collectionId_fkey" FOREIGN KEY ("collectionId") REFERENCES "StreetCollection"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "StreetCollectionItem" ADD CONSTRAINT "StreetCollectionItem_modelId_fkey" FOREIGN KEY ("modelId") REFERENCES "StreetModel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "StreetPlacement" ADD CONSTRAINT "StreetPlacement_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "StreetCollectionItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "StreetPlacement" ADD CONSTRAINT "StreetPlacement_logoId_fkey" FOREIGN KEY ("logoId") REFERENCES "StreetLogo"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "StreetLogoSize" ADD CONSTRAINT "StreetLogoSize_placementId_fkey" FOREIGN KEY ("placementId") REFERENCES "StreetPlacement"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "StreetDistance" ADD CONSTRAINT "StreetDistance_placementId_fkey" FOREIGN KEY ("placementId") REFERENCES "StreetPlacement"("id") ON DELETE CASCADE ON UPDATE CASCADE;
