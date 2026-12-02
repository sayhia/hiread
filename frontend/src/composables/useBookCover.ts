import { computed, onBeforeUnmount, ref, watch, type Ref } from "vue";
import { useQuery } from "@tanstack/vue-query";
import * as api from "../api";

/**
 * Fetches cover bytes for a book via vue-query and manages a single ObjectURL,
 * automatically revoking stale URLs when the book changes or component unmounts.
 */
export function useBookCover(bookId: Ref<number | null>, enabled: Ref<boolean>) {
  const coverUrl = ref<string | null>(null);
  let objectUrl: string | null = null;

  function releaseCover() {
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
      objectUrl = null;
    }
    coverUrl.value = null;
  }

  const query = useQuery({
    queryKey: computed(() => ["cover", bookId.value ?? 0] as const),
    queryFn: () => api.coverBytes(bookId.value as number),
    enabled: computed(() => bookId.value != null && enabled.value),
    staleTime: 24 * 60 * 60 * 1000,
  });

  watch(
    query.data,
    (bytes) => {
      releaseCover();
      if (!bytes?.length || bookId.value == null) return;
      objectUrl = URL.createObjectURL(new Blob([bytes as BlobPart]));
      coverUrl.value = objectUrl;
    },
    { immediate: true },
  );

  onBeforeUnmount(releaseCover);

  return { coverUrl, releaseCover };
}
