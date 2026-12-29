-- Збір перед стартом і PIN на екрані вчителя.
ALTER TABLE "Pupil" ADD COLUMN "pin" TEXT;
ALTER TABLE "Session" ADD COLUMN "startsAt" DATETIME;
ALTER TABLE "Attempt" ADD COLUMN "joinedAt" DATETIME;
-- Сесії до 19.10.2026 починались одразу після відкриття.
UPDATE "Session" SET "startsAt" = "openedAt";
UPDATE "Attempt" SET "joinedAt" = "startedAt" WHERE "deviceId" IS NOT NULL;
