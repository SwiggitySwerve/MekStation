// node --test reporter: one JSON line per finished test and per finished file.
export default async function* reporter(source) {
  for await (const { type, data } of source) {
    if (type === 'test:pass' || type === 'test:fail') {
      yield JSON.stringify({
        type,
        file: data.file,
        name: data.name,
        nesting: data.nesting,
        kind: data.details?.type,
        skip: data.skip !== undefined || data.todo !== undefined,
        ms: data.details?.duration_ms,
        error:
          type === 'test:fail'
            ? String(
                data.details?.error?.cause?.message ??
                  data.details?.error?.message ??
                  data.details?.error,
              )
            : undefined,
      }) + '\n';
    } else if (type === 'test:summary' && data.file) {
      yield JSON.stringify({ type, file: data.file, ms: data.duration_ms, success: data.success }) + '\n';
    }
  }
}
