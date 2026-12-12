-- Explicit per-device opt-in for institution identity in OS notifications.
ALTER TABLE notification_devices ADD COLUMN show_institution boolean NOT NULL DEFAULT false;
