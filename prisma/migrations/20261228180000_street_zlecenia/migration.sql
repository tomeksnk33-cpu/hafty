-- Zlecenia produkcyjne STREET AUTONOMY (nowe tabele, bez zmian w istniejących danych).
CREATE TABLE "StreetOrder" (
    "id" TEXT NOT NULL,
    "number" SERIAL NOT NULL,
    "collectionName" TEXT NOT NULL,
    "notes" TEXT,
    "email" TEXT NOT NULL,
    "pdfUrl" TEXT,
    "pdfPathname" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sentAt" TIMESTAMP(3),
    "mailError" TEXT,

    CONSTRAINT "StreetOrder_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "StreetOrderLine" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "item" INTEGER NOT NULL,
    "modelName" TEXT NOT NULL,
    "size" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,

    CONSTRAINT "StreetOrderLine_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "StreetOrder_number_key" ON "StreetOrder"("number");
CREATE INDEX "StreetOrder_createdAt_idx" ON "StreetOrder"("createdAt");
CREATE INDEX "StreetOrderLine_orderId_position_idx" ON "StreetOrderLine"("orderId", "position");

ALTER TABLE "StreetOrderLine" ADD CONSTRAINT "StreetOrderLine_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "StreetOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;
