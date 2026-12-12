CREATE TABLE `billing_payments` (
	`id` int AUTO_INCREMENT NOT NULL,
	`owner_id` int NOT NULL,
	`kind` enum('months','buy','year') NOT NULL,
	`units` int NOT NULL DEFAULT 1,
	`amount_cents` int NOT NULL,
	`method` enum('mpesa','manual') NOT NULL,
	`status` enum('pending','paid','failed') NOT NULL DEFAULT 'pending',
	`checkout_request_id` varchar(80),
	`phone` varchar(20),
	`mpesa_code` varchar(32),
	`result_desc` varchar(255),
	`note` varchar(255),
	`recorded_by` varchar(120),
	`paid_until_after` timestamp,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`paid_at` timestamp,
	CONSTRAINT `billing_payments_id` PRIMARY KEY(`id`),
	CONSTRAINT `billing_checkout_uq` UNIQUE(`checkout_request_id`)
);
--> statement-breakpoint
CREATE TABLE `platform_settings` (
	`id` int NOT NULL,
	`mpesa_env` enum('sandbox','production') NOT NULL DEFAULT 'sandbox',
	`mpesa_type` enum('paybill','till') NOT NULL DEFAULT 'till',
	`mpesa_shortcode` varchar(20),
	`mpesa_till_number` varchar(20),
	`mpesa_consumer_key_enc` text,
	`mpesa_consumer_secret_enc` text,
	`mpesa_passkey_enc` text,
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `platform_settings_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `owners` ADD `plan` enum('none','monthly','try_to_buy','owned','free') DEFAULT 'none' NOT NULL;--> statement-breakpoint
ALTER TABLE `owners` ADD `paid_until` timestamp;--> statement-breakpoint
ALTER TABLE `owners` ADD `trial_months_paid` int DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `owners` ADD `buy_credit_cents` int DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE INDEX `billing_owner_idx` ON `billing_payments` (`owner_id`,`created_at`);--> statement-breakpoint
-- Accounts that existed before billing get 30 days before their first payment is due.
UPDATE `owners` SET `paid_until` = DATE_ADD(NOW(), INTERVAL 30 DAY) WHERE `paid_until` IS NULL;
