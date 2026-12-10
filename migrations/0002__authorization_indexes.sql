-- Support reverse lookups for authorization joins and parent-side foreign key checks.
CREATE INDEX idx_user_roles_role ON user_roles(role_id);
CREATE INDEX idx_role_permissions_permission ON role_permissions(permission_id);
