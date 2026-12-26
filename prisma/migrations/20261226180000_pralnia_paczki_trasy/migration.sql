-- Kierowca zabiera pojedyncze paczki: wydanie wskazuje numer paczki, wpis trasy też.
ALTER TABLE "LaundryStockMove" ADD COLUMN "fromPackageNo" INTEGER;
CREATE INDEX "LaundryStockMove_fromPackageNo_idx" ON "LaundryStockMove"("fromPackageNo");
ALTER TABLE "LaundryRouteEntry" ADD COLUMN "packageNo" INTEGER;
