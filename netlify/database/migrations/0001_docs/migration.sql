CREATE TABLE IF NOT EXISTS docs(collection text NOT NULL, id text NOT NULL, data jsonb NOT NULL, updated_at timestamptz DEFAULT now(), PRIMARY KEY(collection,id));
CREATE INDEX IF NOT EXISTS docs_coll_idx ON docs(collection);
CREATE INDEX IF NOT EXISTS docs_data_idx ON docs USING gin(data);
