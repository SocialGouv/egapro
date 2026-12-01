-- Fictitious rows loaded into the source database by test/run.sh, on top of the dev seed.
-- Every personal value carries a sentinel (the word "sentinelle", a 0612 phone, the 203.0.113.42
-- documentation IP): test/run.sh fails if one of them survives the dump and restore.
-- Public values (SIREN, company name, aggregates) must survive unchanged.

INSERT INTO public.app_company (siren, name, address, city)
VALUES ('552100554', 'PUBLIQUE SA', '1 RUE DE LA PAIX 75002 PARIS', 'PARIS');

INSERT INTO public.app_user (id, email, first_name, last_name, phone)
VALUES
  ('0b6b3f2e-1111-4c3a-9d55-000000000001', 'Alice.Sentinelle@entreprise-sentinelle.fr', 'Alice', 'Sentinelle', '0612345678'),
  ('0b6b3f2e-1111-4c3a-9d55-000000000002', 'bob.sentinelle@entreprise-sentinelle.fr', NULL, NULL, NULL);

INSERT INTO public.app_user_company (user_id, siren)
VALUES ('0b6b3f2e-1111-4c3a-9d55-000000000001', '552100554');

INSERT INTO public.app_declaration (id, siren, year, declarant_id)
VALUES ('0b6b3f2e-2222-4c3a-9d55-000000000001', '552100554', 2026, '0b6b3f2e-1111-4c3a-9d55-000000000001');

INSERT INTO public.app_file (id, declaration_id, file_name, file_path, type, uploaded_at)
VALUES (
  '0b6b3f2e-3333-4c3a-9d55-000000000001', '0b6b3f2e-2222-4c3a-9d55-000000000001',
  'Avis CSE - Alice Sentinelle.pdf', '552100554/2026/Avis CSE - Alice Sentinelle.pdf', 'cse_opinion', now()
);

INSERT INTO public.app_referent (id, region, county, name, type, value, principal, substitute_name, substitute_email)
VALUES
  ('0b6b3f2e-4444-4c3a-9d55-000000000001', '11', '75', 'Claude Sentinelle', 'email', 'ALICE.sentinelle@entreprise-sentinelle.fr',
   true, 'Dominique Sentinelle', 'dominique.sentinelle@dreets-sentinelle.fr'),
  ('0b6b3f2e-4444-4c3a-9d55-000000000002', '93', '13', 'Camille Sentinelle', 'url', 'https://paca.dreets.gouv.fr/egalite-pro',
   true, NULL, NULL);

INSERT INTO public.app_representation_declaration
  (id, siren, year, legacy_declarant, publish_modalities, publish_url, draft)
VALUES (
  '0b6b3f2e-5555-4c3a-9d55-000000000001', '552100554', 2025,
  '{"email": "alice.sentinelle@entreprise-sentinelle.fr", "lastname": "Sentinelle", "firstname": "Alice", "phone": "06 12 34 56 78"}',
  'Contacter Alice Sentinelle au 06.12.34.56.78',
  'https://publique.example.org/index Contact : rh-sentinelle@entreprise-sentinelle.fr ou 0612345679',
  '{"publishUrl": "rh-sentinelle@entreprise-sentinelle.fr", "publishModalities": "voir Alice Sentinelle", "executiveWomenPercent": 40}'
);

INSERT INTO audit.action_log (id, action, status, category, created_at, user_email, ip_address, user_agent)
VALUES ('0b6b3f2e-6666-4c3a-9d55-000000000001', 'declaration.submit', 'success', 'mutation', now(),
        'alice.sentinelle@entreprise-sentinelle.fr', '203.0.113.42', 'Sentinelle-Agent/1.0');
