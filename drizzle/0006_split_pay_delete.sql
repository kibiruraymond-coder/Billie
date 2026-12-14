ALTER TABLE `mpesa_requests` ADD `cash_cents` int DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `products` ADD `deleted_at` timestamp;