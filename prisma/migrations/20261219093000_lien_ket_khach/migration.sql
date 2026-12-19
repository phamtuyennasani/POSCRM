ALTER TABLE `customers` ADD COLUMN wallet_id CHAR(26) NULL;
CREATE UNIQUE INDEX customers_branch_id_wallet_id_key ON customers(branch_id, wallet_id);
CREATE INDEX customers_wallet_id_idx ON customers(wallet_id);
