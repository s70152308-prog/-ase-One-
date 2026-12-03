const SUPABASE_URL = 'https://ixmqouovkttqtmnnogkj.supabase.co';

const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_UgkLMEhx-PzYY8DVmq-ymw__eQ3yMvd';

window.sb = window.supabase.createClient(
  SUPABASE_URL,
  SUPABASE_PUBLISHABLE_KEY
);
