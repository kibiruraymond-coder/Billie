CREATE TABLE `etims_items` (
	`shop_id` int NOT NULL,
	`product_id` int NOT NULL,
	`item_code` varchar(20) NOT NULL,
	CONSTRAINT `etims_items_shop_id_product_id_pk` PRIMARY KEY(`shop_id`,`product_id`)
);
--> statement-breakpoint
ALTER TABLE `products` ADD `kra_item_class` varchar(10);--> statement-breakpoint
ALTER TABLE `sales` ADD `etims_status` enum('none','pending','sent','failed') DEFAULT 'none' NOT NULL;--> statement-breakpoint
ALTER TABLE `sales` ADD `etims_invoice_no` int;--> statement-breakpoint
ALTER TABLE `sales` ADD `etims_credit_invoice_no` int;--> statement-breakpoint
ALTER TABLE `sales` ADD `etims_receipt_no` int;--> statement-breakpoint
ALTER TABLE `sales` ADD `etims_total_receipt_no` int;--> statement-breakpoint
ALTER TABLE `sales` ADD `etims_internal_data` varchar(100);--> statement-breakpoint
ALTER TABLE `sales` ADD `etims_signature` varchar(100);--> statement-breakpoint
ALTER TABLE `sales` ADD `etims_sdc_time` varchar(20);--> statement-breakpoint
ALTER TABLE `sales` ADD `etims_error` varchar(255);--> statement-breakpoint
ALTER TABLE `sales` ADD `etims_attempts` int DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `sales` ADD `etims_void_status` enum('none','pending','sent','failed') DEFAULT 'none' NOT NULL;--> statement-breakpoint
ALTER TABLE `shops` ADD `etims_enabled` boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `shops` ADD `etims_env` enum('sandbox','production') DEFAULT 'sandbox' NOT NULL;--> statement-breakpoint
ALTER TABLE `shops` ADD `etims_branch_id` varchar(2) DEFAULT '00' NOT NULL;--> statement-breakpoint
ALTER TABLE `shops` ADD `etims_device_serial` varchar(100);--> statement-breakpoint
ALTER TABLE `shops` ADD `etims_cmc_key_enc` text;--> statement-breakpoint
ALTER TABLE `shops` ADD `etims_sdc_id` varchar(40);--> statement-breakpoint
ALTER TABLE `shops` ADD `etims_mrc_no` varchar(40);--> statement-breakpoint
ALTER TABLE `shops` ADD `etims_default_item_class` varchar(10);--> statement-breakpoint
ALTER TABLE `shops` ADD `etims_next_invoice_no` int DEFAULT 1 NOT NULL;