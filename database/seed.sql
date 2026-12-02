-- Adds samples only to an empty table. Existing tasks are preserved.
INSERT INTO tasks (title, description, status)
SELECT title, description, status FROM (VALUES
    ('Explore the API', 'Use curl to create a task and inspect the response headers.', 'completed'),
    ('Check database readiness', 'Compare liveness and readiness when PostgreSQL is unavailable.', 'in_progress'),
    ('Run a second backend', 'Give each process a different port and instance ID.', 'pending')
) AS samples(title, description, status)
WHERE NOT EXISTS (SELECT 1 FROM tasks);
