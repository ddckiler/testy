-- Коли учень бачить правильні відповіді: одразу після перевірки чи, для контрольних, коли вчитель завершить тест.
ALTER TABLE "Session" ADD COLUMN "showAnswers" TEXT NOT NULL DEFAULT 'immediately';
