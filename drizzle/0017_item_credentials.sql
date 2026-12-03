CREATE TABLE "item_credentials" (
	"item_id" uuid NOT NULL,
	"credential_id" uuid NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "item_credentials_item_id_credential_id_pk" PRIMARY KEY("item_id","credential_id")
);
--> statement-breakpoint
ALTER TABLE "item_credentials" ADD CONSTRAINT "item_credentials_item_id_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item_credentials" ADD CONSTRAINT "item_credentials_credential_id_credentials_id_fk" FOREIGN KEY ("credential_id") REFERENCES "public"."credentials"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "item_credentials_credential_idx" ON "item_credentials" USING btree ("credential_id");