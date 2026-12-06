-- CreateEnum
CREATE TYPE "SanokMeter" AS ENUM ('GAS', 'WATER', 'POWER');

-- CreateTable
CREATE TABLE "SanokClient" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SanokClient_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SanokIntake" (
    "id" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "kg" DOUBLE PRECISION NOT NULL,
    "date" DATE NOT NULL,
    "workerName" TEXT NOT NULL,
    "userId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SanokIntake_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SanokMeterReading" (
    "id" TEXT NOT NULL,
    "meter" "SanokMeter" NOT NULL,
    "value" DOUBLE PRECISION NOT NULL,
    "date" DATE NOT NULL,
    "workerName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SanokMeterReading_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SanokMonth" (
    "month" TEXT NOT NULL,
    "washedKg" DOUBLE PRECISION,
    "updatedBy" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SanokMonth_pkey" PRIMARY KEY ("month")
);

-- CreateTable
CREATE TABLE "SanokChemical" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "price" DOUBLE PRECISION,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SanokChemical_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SanokChemicalChange" (
    "id" TEXT NOT NULL,
    "chemicalId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "workerName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SanokChemicalChange_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SanokMachine" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SanokMachine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SanokMachineDay" (
    "id" TEXT NOT NULL,
    "machineId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "kg" DOUBLE PRECISION NOT NULL,
    "workerName" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SanokMachineDay_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SanokSettings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "gasPrice" DOUBLE PRECISION,
    "waterPrice" DOUBLE PRECISION,
    "powerPrice" DOUBLE PRECISION,

    CONSTRAINT "SanokSettings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SanokClient_name_key" ON "SanokClient"("name");

-- CreateIndex
CREATE INDEX "SanokIntake_date_idx" ON "SanokIntake"("date");

-- CreateIndex
CREATE INDEX "SanokMeterReading_meter_date_idx" ON "SanokMeterReading"("meter", "date");

-- CreateIndex
CREATE UNIQUE INDEX "SanokChemical_name_key" ON "SanokChemical"("name");

-- CreateIndex
CREATE INDEX "SanokChemicalChange_date_idx" ON "SanokChemicalChange"("date");

-- CreateIndex
CREATE UNIQUE INDEX "SanokMachine_name_key" ON "SanokMachine"("name");

-- CreateIndex
CREATE INDEX "SanokMachineDay_date_idx" ON "SanokMachineDay"("date");

-- CreateIndex
CREATE UNIQUE INDEX "SanokMachineDay_machineId_date_key" ON "SanokMachineDay"("machineId", "date");

-- AddForeignKey
ALTER TABLE "SanokIntake" ADD CONSTRAINT "SanokIntake_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "SanokClient"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SanokChemicalChange" ADD CONSTRAINT "SanokChemicalChange_chemicalId_fkey" FOREIGN KEY ("chemicalId") REFERENCES "SanokChemical"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SanokMachineDay" ADD CONSTRAINT "SanokMachineDay_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES "SanokMachine"("id") ON DELETE CASCADE ON UPDATE CASCADE;

