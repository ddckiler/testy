-- Вхід на урок за іменем, без PIN; «з PIN» — для контрольних.
ALTER TABLE "Session" ADD COLUMN "joinMode" TEXT NOT NULL DEFAULT 'list';
