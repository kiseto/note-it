CREATE TABLE "hidden_move_receipts" (
	"operation_id" uuid PRIMARY KEY NOT NULL,
	"vault_id" uuid NOT NULL,
	"direction" text NOT NULL,
	"note_id" uuid NOT NULL,
	"result_record" jsonb NOT NULL,
	"superseded" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "hidden_move_receipts_direction" CHECK ("hidden_move_receipts"."direction" in ('to-hidden', 'to-main')),
	CONSTRAINT "hidden_move_receipts_result_object" CHECK (jsonb_typeof("hidden_move_receipts"."result_record") = 'object')
);
--> statement-breakpoint
CREATE TABLE "hidden_notes" (
	"id" uuid PRIMARY KEY NOT NULL,
	"envelope" jsonb NOT NULL,
	"z_index" bigint NOT NULL,
	"revision" bigint DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "hidden_notes_z_index_bounds" CHECK ("hidden_notes"."z_index" between 1 and 9007199254740991),
	CONSTRAINT "hidden_notes_revision_bounds" CHECK ("hidden_notes"."revision" between 1 and 9007199254740991),
	CONSTRAINT "hidden_notes_envelope_shape" CHECK (
    jsonb_typeof("hidden_notes"."envelope") = 'object'
    and "hidden_notes"."envelope" ?& array['v', 'mode', 'iv', 'ciphertext']
    and "hidden_notes"."envelope" - array['v', 'mode', 'iv', 'ciphertext', 'wrappedKey'] = '{}'::jsonb
    and "hidden_notes"."envelope"->'v' = '1'::jsonb
    and jsonb_typeof("hidden_notes"."envelope"->'iv') = 'string'
    and jsonb_typeof("hidden_notes"."envelope"->'ciphertext') = 'string'
    and (
      ("hidden_notes"."envelope"->'mode' = '"vault"'::jsonb and not ("hidden_notes"."envelope" ? 'wrappedKey'))
      or ("hidden_notes"."envelope"->'mode' = '"sealed"'::jsonb and "hidden_notes"."envelope" ? 'wrappedKey'
        and jsonb_typeof("hidden_notes"."envelope"->'wrappedKey') = 'string')
    )
  )
);
--> statement-breakpoint
CREATE TABLE "hidden_vault" (
	"id" text PRIMARY KEY DEFAULT 'default' NOT NULL,
	"vault_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"key_version" bigint DEFAULT 1 NOT NULL,
	"next_revision" bigint DEFAULT 1 NOT NULL,
	"kdf" jsonb NOT NULL,
	"wrapped_vault_key" text NOT NULL,
	"wrapped_vault_key_iv" text NOT NULL,
	"verifier" text NOT NULL,
	"verifier_iv" text NOT NULL,
	"seal_public_key_jwk" jsonb NOT NULL,
	"wrapped_seal_private_key" text NOT NULL,
	"wrapped_seal_private_key_iv" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "hidden_vault_singleton" CHECK ("hidden_vault"."id" = 'default'),
	CONSTRAINT "hidden_vault_version" CHECK ("hidden_vault"."version" = 1),
	CONSTRAINT "hidden_vault_key_version" CHECK ("hidden_vault"."key_version" between 1 and 9007199254740991),
	CONSTRAINT "hidden_vault_next_revision" CHECK ("hidden_vault"."next_revision" between 1 and 9007199254740991),
	CONSTRAINT "hidden_vault_kdf_object" CHECK (jsonb_typeof("hidden_vault"."kdf") = 'object'),
	CONSTRAINT "hidden_vault_public_key_object" CHECK (jsonb_typeof("hidden_vault"."seal_public_key_jwk") = 'object')
);
--> statement-breakpoint
CREATE UNIQUE INDEX "hidden_notes_z_index_key" ON "hidden_notes" USING btree ("z_index");