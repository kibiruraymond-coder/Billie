CREATE TABLE `product_changes` (
	`id` int AUTO_INCREMENT NOT NULL,
	`owner_id` int NOT NULL,
	`product_id` int NOT NULL,
	`field` enum('name','price','cost','barcode','active') NOT NULL,
	`old_value` varchar(190),
	`new_value` varchar(190),
	`by_name` varchar(120) NOT NULL,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `product_changes_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `purchase_order_lines` (
	`id` int AUTO_INCREMENT NOT NULL,
	`order_id` int NOT NULL,
	`product_id` int NOT NULL,
	`quantity` decimal(12,3) NOT NULL,
	`unit_cost_cents` int NOT NULL,
	`line_total_cents` int NOT NULL,
	CONSTRAINT `purchase_order_lines_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `purchase_orders` (
	`id` int AUTO_INCREMENT NOT NULL,
	`shop_id` int NOT NULL,
	`supplier` varchar(160),
	`reference` varchar(80),
	`note` varchar(255),
	`status` enum('draft','received') NOT NULL DEFAULT 'draft',
	`total_cents` int NOT NULL DEFAULT 0,
	`created_by` varchar(120) NOT NULL,
	`received_by` varchar(120),
	`received_at` timestamp,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `purchase_orders_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `stock_movements` ADD `unit_cost_cents` int;--> statement-breakpoint
ALTER TABLE `stock_movements` ADD `purchase_order_id` int;--> statement-breakpoint
CREATE INDEX `product_changes_product_idx` ON `product_changes` (`product_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `purchase_order_lines_order_idx` ON `purchase_order_lines` (`order_id`);--> statement-breakpoint
CREATE INDEX `purchase_orders_shop_idx` ON `purchase_orders` (`shop_id`,`created_at`);