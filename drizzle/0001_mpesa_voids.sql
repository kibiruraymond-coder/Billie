CREATE TABLE `mpesa_requests` (
	`id` int AUTO_INCREMENT NOT NULL,
	`shop_id` int NOT NULL,
	`checkout_request_id` varchar(80) NOT NULL,
	`merchant_request_id` varchar(80),
	`phone` varchar(20) NOT NULL,
	`amount_cents` int NOT NULL,
	`status` enum('pending','paid','failed') NOT NULL DEFAULT 'pending',
	`result_code` varchar(16),
	`result_desc` varchar(255),
	`receipt_number` varchar(32),
	`cart_json` text NOT NULL,
	`seller_json` text NOT NULL,
	`sale_id` int,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `mpesa_requests_id` PRIMARY KEY(`id`),
	CONSTRAINT `mpesa_checkout_uq` UNIQUE(`checkout_request_id`)
);
--> statement-breakpoint
ALTER TABLE `payments` ADD `phone` varchar(20);--> statement-breakpoint
ALTER TABLE `payments` ADD `manual` boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `sales` ADD `voided_at` timestamp;--> statement-breakpoint
ALTER TABLE `sales` ADD `voided_by` varchar(120);--> statement-breakpoint
ALTER TABLE `sales` ADD `void_reason` varchar(255);--> statement-breakpoint
ALTER TABLE `sales` ADD `client_id` varchar(64);--> statement-breakpoint
ALTER TABLE `shops` ADD `mpesa_enabled` boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `shops` ADD `mpesa_env` enum('sandbox','production') DEFAULT 'sandbox' NOT NULL;--> statement-breakpoint
ALTER TABLE `shops` ADD `mpesa_type` enum('paybill','till') DEFAULT 'till' NOT NULL;--> statement-breakpoint
ALTER TABLE `shops` ADD `mpesa_shortcode` varchar(20);--> statement-breakpoint
ALTER TABLE `shops` ADD `mpesa_till_number` varchar(20);--> statement-breakpoint
ALTER TABLE `shops` ADD `mpesa_consumer_key_enc` text;--> statement-breakpoint
ALTER TABLE `shops` ADD `mpesa_consumer_secret_enc` text;--> statement-breakpoint
ALTER TABLE `shops` ADD `mpesa_passkey_enc` text;--> statement-breakpoint
ALTER TABLE `sales` ADD CONSTRAINT `sales_shop_client_uq` UNIQUE(`shop_id`,`client_id`);--> statement-breakpoint
CREATE INDEX `mpesa_shop_idx` ON `mpesa_requests` (`shop_id`);