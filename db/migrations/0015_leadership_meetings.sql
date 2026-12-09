-- Leadership plans meetings and adds calls again: leaders join key client calls, so they need the same meeting tools
-- as the sales team. (0014 had made leadership oversight only.)
INSERT INTO role_permissions (role_key, permission_key) VALUES ('leadership', 'transcript.process')
ON CONFLICT DO NOTHING;
