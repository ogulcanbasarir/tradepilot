// Taslağı kullanıcının kendi e-posta uygulamasında açan bağlantı. Hiçbir şey göndermez.
// Alıcı adresi bilerek boştur: kime gideceğini kullanıcı e-posta uygulamasında kendisi yazar. Satır sonları RFC 6068 gereği CRLF'dir.
export const mailtoOf = (subject: string, body: string): string =>
  `mailto:?subject=${encodeURIComponent(subject.replace(/[\r\n]+/g, " "))}&body=${encodeURIComponent(body.replace(/\r?\n/g, "\r\n"))}`;
