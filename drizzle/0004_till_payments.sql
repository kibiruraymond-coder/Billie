CREATE TABLE `mpesa_till_payments` (
	`id` int AUTO_INCREMENT NOT NULL,
	`shop_id` int NOT NULL,
	`trans_id` varchar(32) NOT NULL,
	`amount_cents` int NOT NULL,
	`payer_name` varchar(120),
	`phone` varchar(80),
	`bill_ref` varchar(40),
	`trans_time` varchar(20),
	`sale_id` int,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `mpesa_till_payments_id` PRIMARY KEY(`id`),
	CONSTRAINT `till_payments_trans_uq` UNIQUE(`trans_id`)
);
--> statement-breakpoint
ALTER TABLE `payments` ADD `payer_name` varchar(120);--> statement-breakpoint
ALTER TABLE `shops` ADD `c2b_registered_at` timestamp;--> statement-breakpoint
ALTER TABLE `shops` ADD `c2b_registered_url` varchar(255);--> statement-breakpoint
CREATE INDEX `till_payments_shop_idx` ON `mpesa_till_payments` (`shop_id`,`created_at`);