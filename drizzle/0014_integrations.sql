CREATE TABLE "breach_checks" (
	"kind" text NOT NULL,
	"entity_id" uuid NOT NULL,
	"field" text NOT NULL,
	"org_id" uuid NOT NULL,
	"cipher_hash" text NOT NULL,
	"count" integer NOT NULL,
	"checked_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "breach_checks_kind_entity_id_field_pk" PRIMARY KEY("kind","entity_id","field")
);
--> statement-breakpoint
CREATE TABLE "integration_links" (
	"source" text NOT NULL,
	"external_id" text NOT NULL,
	"org_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"entity_id" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "integration_links_source_external_id_pk" PRIMARY KEY("source","external_id")
);
--> statement-breakpoint
ALTER TABLE "breach_checks" ADD CONSTRAINT "breach_checks_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "integration_links" ADD CONSTRAINT "integration_links_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "breach_checks_org_idx" ON "breach_checks" USING btree ("org_id");--> statement-breakpoint
CREATE INDEX "integration_links_entity_idx" ON "integration_links" USING btree ("kind","entity_id");