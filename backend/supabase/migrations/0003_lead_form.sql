-- The dealer's "Vehicle Inquiry" form, created in their portal at provisioning time.
-- The public storefront posts to it so leads land in the dealer's own CRM.
alter table dealers add column if not exists lead_form_id text;
