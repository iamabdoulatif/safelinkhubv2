-- Sessions révocables : toute session émise avant cette date est refusée.
alter table users add column if not exists sessions_valid_from timestamp;
