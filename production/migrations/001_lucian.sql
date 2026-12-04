BEGIN;
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS citext;
CREATE SCHEMA IF NOT EXISTS lucian;
SET search_path TO lucian, public;

CREATE TYPE contact_status AS ENUM ('candidate','verified','invalid','unsubscribed','blocked');
CREATE TYPE message_status AS ENUM ('draft','needs_review','approved','scheduled','claimed','submitted','accepted','delivered','deferred','bounced','complained','replied','unsubscribed','blocked','failed','unknown');
CREATE TYPE event_type AS ENUM ('submitted','accepted','delivered','deferred','bounced_soft','bounced_hard','complained','opened','clicked','replied','unsubscribed','failed','unknown');

CREATE TABLE companies (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), legal_name text NOT NULL, trading_name text,
 domain citext UNIQUE, website text, country_code char(2) DEFAULT 'AR', region text, city text,
 segment text NOT NULL, status text NOT NULL DEFAULT 'candidate', fit_score smallint CHECK(fit_score BETWEEN 0 AND 100),
 fit_reason text, source_url text, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE contacts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
 full_name text NOT NULL, job_title text, email citext, email_verification_status text NOT NULL DEFAULT 'unknown',
 email_verification_source text, status contact_status NOT NULL DEFAULT 'candidate', decision_role text, source_url text,
 personalization_evidence jsonb NOT NULL DEFAULT '{}', created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(company_id,email)
);
CREATE TABLE contact_permissions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), contact_id uuid NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
 status text NOT NULL CHECK(status IN('unknown','legitimate_interest_reviewed','opted_in','opted_out')),
 evidence text, captured_at timestamptz, source text, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE products (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), sku text UNIQUE NOT NULL, name text NOT NULL, active boolean NOT NULL DEFAULT true,
 currency char(3) DEFAULT 'ARS', retail_price numeric(14,2), professional_price numeric(14,2), lead_time_days integer,
 weekly_capacity integer, technical_sheet_url text, facts jsonb NOT NULL DEFAULT '{}', created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE offers (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), product_id uuid NOT NULL REFERENCES products(id), name text NOT NULL,
 segment text NOT NULL, market text NOT NULL, version integer NOT NULL DEFAULT 1, value_proposition text NOT NULL,
 call_to_action text NOT NULL, constraints jsonb NOT NULL DEFAULT '{}', active boolean NOT NULL DEFAULT true, UNIQUE(name,version)
);
CREATE TABLE campaigns (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL, offer_id uuid REFERENCES offers(id), status text NOT NULL DEFAULT 'draft',
 daily_limit integer NOT NULL DEFAULT 5 CHECK(daily_limit BETWEEN 1 AND 100), timezone text NOT NULL DEFAULT 'America/Argentina/Buenos_Aires',
 starts_at timestamptz, ends_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE campaign_contacts (
 campaign_id uuid NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE, contact_id uuid NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
 status text NOT NULL DEFAULT 'pending', sequence_step smallint NOT NULL DEFAULT 0, next_action_at timestamptz,
 approved_by text, approved_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(campaign_id,contact_id)
);
CREATE TABLE suppression_list (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email citext, domain citext, reason text NOT NULL, source text NOT NULL,
 permanent boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now(), CHECK(email IS NOT NULL OR domain IS NOT NULL)
);
CREATE UNIQUE INDEX suppression_email_uidx ON suppression_list(email) WHERE email IS NOT NULL;
CREATE UNIQUE INDEX suppression_domain_uidx ON suppression_list(domain) WHERE domain IS NOT NULL;
CREATE TABLE messages (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), campaign_id uuid REFERENCES campaigns(id), contact_id uuid NOT NULL REFERENCES contacts(id),
 parent_message_id uuid REFERENCES messages(id), sequence_step smallint NOT NULL DEFAULT 1, provider text NOT NULL,
 provider_message_id text, idempotency_key text NOT NULL UNIQUE, from_address citext NOT NULL, reply_to citext NOT NULL,
 to_address citext NOT NULL, subject text NOT NULL, body_text text NOT NULL, body_html text, status message_status NOT NULL DEFAULT 'draft',
 scheduled_at timestamptz, claimed_at timestamptz, claim_token uuid, submitted_at timestamptz, delivered_at timestamptz, replied_at timestamptz,
 failure_code text, failure_detail text, metadata jsonb NOT NULL DEFAULT '{}', created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(provider,provider_message_id)
);
CREATE TABLE message_events (
 id bigserial PRIMARY KEY, message_id uuid REFERENCES messages(id) ON DELETE SET NULL, provider text NOT NULL,
 provider_event_id text, type event_type NOT NULL, occurred_at timestamptz NOT NULL, payload jsonb NOT NULL,
 received_at timestamptz NOT NULL DEFAULT now(), signature_valid boolean NOT NULL DEFAULT false, UNIQUE(provider,provider_event_id)
);
CREATE TABLE conversations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), contact_id uuid NOT NULL REFERENCES contacts(id), root_message_id uuid REFERENCES messages(id),
 subject text, status text NOT NULL DEFAULT 'open', last_activity_at timestamptz NOT NULL DEFAULT now(), created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE inbound_messages (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), conversation_id uuid REFERENCES conversations(id) ON DELETE CASCADE,
 contact_id uuid REFERENCES contacts(id), provider text NOT NULL, provider_message_id text NOT NULL, in_reply_to text,
 from_address citext NOT NULL, to_address citext, subject text, body_text text, body_html text, received_at timestamptz NOT NULL,
 classification text, classification_score numeric(5,4), raw_payload jsonb NOT NULL, UNIQUE(provider,provider_message_id)
);
CREATE TABLE research_jobs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id uuid REFERENCES companies(id) ON DELETE CASCADE,
 status text NOT NULL DEFAULT 'pending', claim_token uuid, claimed_at timestamptz, attempts integer NOT NULL DEFAULT 0,
 evidence jsonb NOT NULL DEFAULT '{}', error text, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE audit_log (
 id bigserial PRIMARY KEY, actor_type text NOT NULL, actor_id text NOT NULL, action text NOT NULL,
 entity_type text NOT NULL, entity_id text NOT NULL, request_id text, before_data jsonb, after_data jsonb, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX research_jobs_claim_idx ON research_jobs(status,created_at) WHERE status='pending';
CREATE INDEX messages_dispatch_idx ON messages(status,scheduled_at) WHERE status IN('approved','scheduled');
CREATE INDEX message_events_message_idx ON message_events(message_id,occurred_at DESC);
CREATE INDEX campaign_contacts_due_idx ON campaign_contacts(status,next_action_at);

CREATE OR REPLACE FUNCTION claim_next_message(p_claim_token uuid) RETURNS SETOF messages LANGUAGE sql AS $$
 UPDATE messages SET status='claimed',claim_token=p_claim_token,claimed_at=now()
 WHERE id=(SELECT m.id FROM messages m JOIN contacts c ON c.id=m.contact_id
  WHERE m.status IN('approved','scheduled') AND COALESCE(m.scheduled_at,now())<=now() AND c.status='verified'
  AND NOT EXISTS(SELECT 1 FROM suppression_list s WHERE s.email=m.to_address OR s.domain=split_part(m.to_address,'@',2))
  ORDER BY COALESCE(m.scheduled_at,m.created_at) FOR UPDATE SKIP LOCKED LIMIT 1) RETURNING *;
$$;
COMMIT;
