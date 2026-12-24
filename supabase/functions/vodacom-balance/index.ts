import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { getVodacomAdapter } from '../_shared/vodacom.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': Deno.env.get('APP_ORIGIN') ?? '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Vary': 'Origin',
}
const phonePattern = /^\+?2588[2-7]\d{7}$/

function reply(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (request.method !== 'POST') return reply({ error: 'Method not allowed' }, 405)

  const token = request.headers.get('Authorization')?.match(/^Bearer\s+(.+)$/i)?.[1]
  if (!token) return reply({ error: 'Authentication required' }, 401)
  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!supabaseUrl || !serviceRoleKey) {
    console.error('Required Supabase function environment is missing')
    return reply({ error: 'Balance service is not configured' }, 500)
  }

  const service = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
  const { data: authData, error: authError } = await service.auth.getUser(token)
  if (authError || !authData.user) return reply({ error: 'Invalid or expired session' }, 401)
  const { data: profile, error: profileError } = await service
    .from('profiles')
    .select('blocked, expires_at')
    .eq('id', authData.user.id)
    .maybeSingle()
  if (profileError) {
    console.error('Unable to verify balance account', profileError.message)
    return reply({ error: 'Could not verify account access' }, 500)
  }
  if (!profile || profile.blocked || new Date(profile.expires_at).getTime() <= Date.now()) {
    return reply({ error: 'Active account access is required' }, 403)
  }

  let body: Record<string, unknown>
  try {
    body = await request.json()
  } catch {
    return reply({ error: 'Request body must be valid JSON' }, 400)
  }
  const phone = typeof body.phone_number === 'string' ? body.phone_number.replace(/[\s-]/g, '') : ''
  if (!phonePattern.test(phone)) return reply({ error: 'Enter a valid Mozambique mobile number' }, 400)

  const { data: linkedNumber, error: numberError } = await service
    .from('linked_phone_numbers')
    .select('id')
    .eq('user_id', authData.user.id)
    .eq('phone_number', phone)
    .maybeSingle()
  if (numberError) {
    console.error('Unable to verify balance phone number', numberError.message)
    return reply({ error: 'Could not verify phone number ownership' }, 500)
  }
  if (!linkedNumber) return reply({ error: 'Phone number must be linked to your account' }, 403)

  try {
    const result = await getVodacomAdapter().getBalance(authData.user.id, phone)
    if (!Number.isSafeInteger(result.availableMb) || result.availableMb < 0 || !Number.isFinite(Date.parse(result.asOf))) {
      console.error('Vodacom adapter returned an invalid balance result')
      return reply({ error: 'Provider response was invalid' }, 502)
    }
    return reply({ balance_mb: result.availableMb, as_of: result.asOf })
  } catch (error) {
    return reply({ error: error instanceof Error ? error.message : 'Authorized Vodacom integration is unavailable' }, 503)
  }
})
