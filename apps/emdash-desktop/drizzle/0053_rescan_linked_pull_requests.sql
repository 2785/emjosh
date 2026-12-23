-- Some links came from commands that only mentioned creating an MR. Chat histories are rescanned
-- at startup, which restores the real ones.
UPDATE `tasks` SET `linked_pull_request_urls` = NULL;
