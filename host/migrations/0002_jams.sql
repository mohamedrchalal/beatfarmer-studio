CREATE TABLE jams (id TEXT PRIMARY KEY, rev INTEGER NOT NULL, data TEXT NOT NULL, touched INTEGER NOT NULL);
CREATE INDEX jams_touched ON jams (touched);
