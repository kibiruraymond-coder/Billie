CREATE TABLE `shifts` (
	`id` int AUTO_INCREMENT NOT NULL,
	`shop_id` int NOT NULL,
	`staff_id` int,
	`seller_name` varchar(120) NOT NULL,
	`opening_float_cents` int NOT NULL DEFAULT 0,
	`opened_at` timestamp NOT NULL DEFAULT (now()),
	`closed_at` timestamp,
	`counted_cash_cents` int,
	`expected_cash_cents` int,
	`closed_by` varchar(120),
	`close_note` varchar(255),
	CONSTRAINT `shifts_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `sales` ADD `shift_id` int;--> statement-breakpoint
ALTER TABLE `shops` ADD `cashier_can_void` boolean DEFAULT true NOT NULL;--> statement-breakpoint
CREATE INDEX `shifts_shop_opened_idx` ON `shifts` (`shop_id`,`opened_at`);--> statement-breakpoint
CREATE INDEX `sales_shift_idx` ON `sales` (`shift_id`);