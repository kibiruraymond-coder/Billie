CREATE TABLE `categories` (
	`id` int AUTO_INCREMENT NOT NULL,
	`owner_id` int NOT NULL,
	`name` varchar(80) NOT NULL,
	CONSTRAINT `categories_id` PRIMARY KEY(`id`),
	CONSTRAINT `categories_owner_name_uq` UNIQUE(`owner_id`,`name`)
);
--> statement-breakpoint
CREATE TABLE `owners` (
	`id` int AUTO_INCREMENT NOT NULL,
	`name` varchar(120) NOT NULL,
	`business_name` varchar(160) NOT NULL,
	`email` varchar(190) NOT NULL,
	`phone` varchar(20),
	`password_hash` varchar(100) NOT NULL,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `owners_id` PRIMARY KEY(`id`),
	CONSTRAINT `owners_email_uq` UNIQUE(`email`)
);
--> statement-breakpoint
CREATE TABLE `payments` (
	`id` int AUTO_INCREMENT NOT NULL,
	`sale_id` int NOT NULL,
	`method` enum('cash','mpesa') NOT NULL,
	`amount_cents` int NOT NULL,
	`reference` varchar(64),
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `payments_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `products` (
	`id` int AUTO_INCREMENT NOT NULL,
	`owner_id` int NOT NULL,
	`name` varchar(160) NOT NULL,
	`barcode` varchar(64),
	`category_id` int,
	`unit` enum('piece','kg','litre','pack') NOT NULL DEFAULT 'piece',
	`price_cents` int NOT NULL,
	`cost_cents` int NOT NULL DEFAULT 0,
	`tax_type` enum('vat16','zero','exempt') NOT NULL DEFAULT 'vat16',
	`active` boolean NOT NULL DEFAULT true,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `products_id` PRIMARY KEY(`id`),
	CONSTRAINT `products_owner_barcode_uq` UNIQUE(`owner_id`,`barcode`)
);
--> statement-breakpoint
CREATE TABLE `sale_items` (
	`id` int AUTO_INCREMENT NOT NULL,
	`sale_id` int NOT NULL,
	`product_id` int NOT NULL,
	`name` varchar(160) NOT NULL,
	`quantity` decimal(12,3) NOT NULL,
	`unit_price_cents` int NOT NULL,
	`unit_cost_cents` int NOT NULL DEFAULT 0,
	`line_total_cents` int NOT NULL,
	`tax_type` enum('vat16','zero','exempt') NOT NULL,
	CONSTRAINT `sale_items_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `sales` (
	`id` int AUTO_INCREMENT NOT NULL,
	`shop_id` int NOT NULL,
	`receipt_no` int NOT NULL,
	`staff_id` int,
	`seller_name` varchar(120) NOT NULL,
	`subtotal_cents` int NOT NULL,
	`discount_cents` int NOT NULL DEFAULT 0,
	`total_cents` int NOT NULL,
	`paid_cents` int NOT NULL,
	`change_cents` int NOT NULL DEFAULT 0,
	`status` enum('completed','voided') NOT NULL DEFAULT 'completed',
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `sales_id` PRIMARY KEY(`id`),
	CONSTRAINT `sales_shop_receipt_uq` UNIQUE(`shop_id`,`receipt_no`)
);
--> statement-breakpoint
CREATE TABLE `shops` (
	`id` int AUTO_INCREMENT NOT NULL,
	`owner_id` int NOT NULL,
	`name` varchar(120) NOT NULL,
	`location` varchar(160),
	`phone` varchar(20),
	`kra_pin` varchar(20),
	`receipt_footer` varchar(255),
	`next_receipt_no` int NOT NULL DEFAULT 1,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `shops_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `staff` (
	`id` int AUTO_INCREMENT NOT NULL,
	`owner_id` int NOT NULL,
	`shop_id` int NOT NULL,
	`name` varchar(120) NOT NULL,
	`role` enum('manager','cashier') NOT NULL DEFAULT 'cashier',
	`pin_hash` varchar(100) NOT NULL,
	`active` boolean NOT NULL DEFAULT true,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `staff_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `stock` (
	`shop_id` int NOT NULL,
	`product_id` int NOT NULL,
	`quantity` decimal(12,3) NOT NULL DEFAULT 0,
	`low_stock_level` decimal(12,3) NOT NULL DEFAULT 0,
	CONSTRAINT `stock_shop_id_product_id_pk` PRIMARY KEY(`shop_id`,`product_id`)
);
--> statement-breakpoint
CREATE TABLE `stock_movements` (
	`id` int AUTO_INCREMENT NOT NULL,
	`shop_id` int NOT NULL,
	`product_id` int NOT NULL,
	`change` decimal(12,3) NOT NULL,
	`reason` enum('sale','receive','adjust','void') NOT NULL,
	`sale_id` int,
	`note` varchar(255),
	`by_name` varchar(120) NOT NULL,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `stock_movements_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE INDEX `payments_sale_idx` ON `payments` (`sale_id`);--> statement-breakpoint
CREATE INDEX `products_owner_idx` ON `products` (`owner_id`);--> statement-breakpoint
CREATE INDEX `sale_items_sale_idx` ON `sale_items` (`sale_id`);--> statement-breakpoint
CREATE INDEX `sales_shop_created_idx` ON `sales` (`shop_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `shops_owner_idx` ON `shops` (`owner_id`);--> statement-breakpoint
CREATE INDEX `staff_shop_idx` ON `staff` (`shop_id`);--> statement-breakpoint
CREATE INDEX `movements_shop_product_idx` ON `stock_movements` (`shop_id`,`product_id`);