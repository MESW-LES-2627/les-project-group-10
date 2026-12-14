-- 016_mentor_search.sql
-- Mentor search runs in SQL now (GET /api/mentors). unaccent lets "calculo" match "Cálculo".

CREATE EXTENSION IF NOT EXISTS unaccent;
