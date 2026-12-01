CREATE TABLE "grants" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"user_id" uuid,
	"group_id" uuid,
	"role_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "group_members" (
	"group_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	CONSTRAINT "group_members_group_id_user_id_pk" PRIMARY KEY("group_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "groups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "groups_name_unique" UNIQUE("name")
);
--> statement-breakpoint
CREATE TABLE "roles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"permissions" text[] NOT NULL,
	"built_in" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "roles_name_unique" UNIQUE("name")
);
--> statement-breakpoint
ALTER TABLE "grants" ADD CONSTRAINT "grants_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "grants" ADD CONSTRAINT "grants_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "grants" ADD CONSTRAINT "grants_group_id_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "grants" ADD CONSTRAINT "grants_role_id_roles_id_fk" FOREIGN KEY ("role_id") REFERENCES "public"."roles"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "group_members" ADD CONSTRAINT "group_members_group_id_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "group_members" ADD CONSTRAINT "group_members_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "grants_org_user_idx" ON "grants" USING btree ("org_id","user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "grants_org_group_idx" ON "grants" USING btree ("org_id","group_id");--> statement-breakpoint
CREATE INDEX "grants_user_idx" ON "grants" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "grants_group_idx" ON "grants" USING btree ("group_id");--> statement-breakpoint
CREATE INDEX "group_members_user_idx" ON "group_members" USING btree ("user_id");--> statement-breakpoint
ALTER TABLE "grants" ADD CONSTRAINT "grants_one_principal" CHECK (("user_id" IS NULL) <> ("group_id" IS NULL));
--> statement-breakpoint
INSERT INTO "roles" ("id", "name", "description", "permissions", "built_in") VALUES
  ('00000000-0000-4000-8000-000000000001', 'Viewer', 'Sees entries but not their passwords, keys or one-time codes.', ARRAY['view'], true),
  ('00000000-0000-4000-8000-000000000002', 'Viewer + secrets', 'Sees entries and can view and copy their secrets, but changes nothing.', ARRAY['view','reveal'], true),
  ('00000000-0000-4000-8000-000000000003', 'Editor', 'Sees and uses secrets, creates and edits entries and folders.', ARRAY['view','reveal','edit'], true),
  ('00000000-0000-4000-8000-000000000004', 'Manager', 'Everything, including deleting entries and managing who has access.', ARRAY['view','reveal','edit','delete','manage'], true);
--> statement-breakpoint
-- Existing per-organization access levels become grants of the matching built-in role.
INSERT INTO "grants" ("org_id", "user_id", "role_id")
SELECT "org_id", "user_id", CASE "level"
  WHEN 'viewer' THEN '00000000-0000-4000-8000-000000000001'::uuid
  WHEN 'editor' THEN '00000000-0000-4000-8000-000000000003'::uuid
  ELSE '00000000-0000-4000-8000-000000000004'::uuid END
FROM "org_access";
