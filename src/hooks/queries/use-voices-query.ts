import { queryKeys } from "@/lib/query/keys";
import { useUser } from "@clerk/expo";
import { useQuery } from "@tanstack/react-query";
import { useSupabase } from "../use-supabase";
import { getVoices } from "@/lib/services/voices";

export function useVoicesQuery() {
  const { user } = useUser();
  const supabase = useSupabase();

  return useQuery({
    queryKey: queryKeys.voices(user?.id),
    queryFn: () => getVoices(supabase, user!.id),
    enabled: !!user,
  });
}