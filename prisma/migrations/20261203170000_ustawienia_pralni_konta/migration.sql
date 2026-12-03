-- Ustawienia stanowiska pralni (pedał, drukarka etykiet) zapisane na koncie pracownika.
ALTER TABLE "User" ADD COLUMN "laundryPrefs" JSONB;
