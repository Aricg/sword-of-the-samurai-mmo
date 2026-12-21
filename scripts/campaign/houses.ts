// Who holds each seat of each of RP's 48 provinces, the same in every campaign: four lords, whose castles they are, and the sixteen
// samurai who serve them. Every family name is used once in all Japan, so a house is known by its name alone, and nothing that
// a player types can be mistaken for one of them.
//
// The lords are the province's leading clans of the Sengoku period, as far as the province had four: the shugo, the daimyo who rose
// in it, and its strongest kokujin. The samurai are their retainers and the province's lesser families. Their names follow
// https://en.wikipedia.org/wiki/List_of_daimy%C5%8Ds_from_the_Sengoku_period where it lists the province, and otherwise the
// common histories of its clans. Where those run out, especially in the smaller western provinces, a seat has a plausible family
// name of the period rather than one recorded there. RP's list has no Owari, Yamashiro, Kawachi, Noto, Awa or Shimotsuke, so
// those provinces' famous houses serve where they later went: the Oda's men in Mino, the Maeda in Kaga, the Hatakeyama in Kii.
import type { Province } from "./provinces.ts";

export type Seats = { lords: readonly string[]; samurai: readonly string[] };

export const houses: Record<Province, Seats> = {
  Satsuma: { lords: ["Shimazu", "Ijuin", "Niiro", "Kimotsuki"],
    samurai: ["Yamada", "Ei", "Tanegashima", "Hokugo", "Kabayama", "Kawakami", "Uwai", "Shibuya", "Iriki", "Togo", "Kedoin", "Machida", "Kawada", "Hishikari", "Ijichi", "Nejime"] },
  Hizen: { lords: ["Ryuzoji", "Arima", "Omura", "Matsura"],
    samurai: ["Nabeshima", "Eriguchi", "Ogawa", "Enjoji", "Ureshino", "Narutomi", "Kamachi", "Hata", "Goto", "Saigo", "Taku", "Ishii", "Isahaya", "Fukahori", "Hirai", "Nagasaki"] },
  Higo: { lords: ["Aso", "Sagara", "Kikuchi", "Nawa"],
    samurai: ["Akahoshi", "Kumabe", "Jo", "Uto", "Amakusa", "Shiki", "Oyano", "Kozura", "Marume", "Fukami", "Kamimura", "Inukai", "Kawajiri", "Ochiai", "Kurokawa", "Mifune"] },
  Hyuga: { lords: ["Ito", "Tsuchimochi", "Nagakura", "Kawasaki"],
    samurai: ["Kiwaki", "Mera", "Fukunaga", "Nishida", "Shiiba", "Kurogi", "Hidaka", "Takaoka", "Nonaka", "Saikawa", "Arakawa", "Hirose", "Kanda", "Morinaga", "Kitagawa", "Miyazaki"] },
  Chikuzen: { lords: ["Akizuki", "Munakata", "Harada", "Tachibana"],
    samurai: ["Tsukushi", "Hoshino", "Kusano", "Kani", "Kawazoe", "Ono", "Shimomura", "Ura", "Monchujo", "Kamata", "Funaki", "Kurate", "Ide", "Yasutake", "Tanaka", "Tachikawa"] },
  Bungo: { lords: ["Otomo", "Tawara", "Saeki", "Ichimada"],
    samurai: ["Yoshihiro", "Uchida", "Eguchi", "Miike", "Kitahara", "Takahashi", "Bekki", "Usuki", "Shiga", "Yoshioka", "Tobaru", "Hetsugi", "Kibe", "Ogata", "Kutami", "Kuroki"] },
  Iyo: { lords: ["Kono", "Saionji", "Utsunomiya", "Kurushima"],
    samurai: ["Hiraoka", "Shigemi", "Doi", "Tokui", "Kanae", "Imaoka", "Kurihara", "Okamoto", "Funakoshi", "Masaki", "Ikazaki", "Ochi", "Noshima", "Inouchi", "Kawahara", "Wakabayashi"] },
  Tosa: { lords: ["Chosokabe", "Ichijo", "Motoyama", "Tsuno"],
    samurai: ["Tani", "Hisatake", "Fukutome", "Kuwana", "Toyonaga", "Yoshida", "Nakajima", "Kosokabe", "Kumon", "Kubokawa", "Kataoka", "Hirao", "Ebuchi", "Tsuboi", "Yamauchi", "Ikegawa"] },
  Sanuki: { lords: ["Sogo", "Kagawa", "Kozai", "Yasutomi"],
    samurai: ["Ueta", "Nase", "Mitani", "Narai", "Kanakura", "Tsuda", "Takamatsu", "Hayashida", "Kanamaru", "Tomita", "Imazato", "Kawakita", "Matsuo", "Takase", "Okada", "Hanejima"] },
  Nagato: { lords: ["Naito", "Sugi", "Nogami", "Toyoda"],
    samurai: ["Hironaka", "Kakinami", "Shirai", "Fukui", "Takamori", "Hosoe", "Yamane", "Nakama", "Ozaki", "Yoshinaga", "Shiota", "Mine", "Tsunoda", "Kushibe", "Hagiwara", "Kuga"] },
  Suwo: { lords: ["Ouchi", "Sue", "Reizei", "Aokage"],
    samurai: ["Iida", "Kurata", "Yamaguchi", "Ninomiya", "Sakurai", "Okamura", "Tomida", "Hatanaka", "Morimoto", "Nomura", "Uchiyama", "Kunimoto", "Hamada", "Tokuyama", "Yanai", "Kuwahara"] },
  Iwami: { lords: ["Masuda", "Yoshimi", "Sufu", "Fukuya"],
    samurai: ["Misumi", "Otsuka", "Sugawara", "Nakamura", "Noguchi", "Mitsuda", "Higashi", "Yokota", "Hamamoto", "Kishi", "Sakamoto", "Yamaji", "Tomonaga", "Kanemitsu", "Murata", "Kajiwara"] },
  Aki: { lords: ["Mori", "Kikkawa", "Kobayakawa", "Shishido"],
    samurai: ["Nomi", "Ankokuji", "Kuchiba", "Katsura", "Kumagai", "Kunishi", "Kodama", "Fukubara", "Hiraga", "Awaya", "Akagawa", "Inoue", "Shiji", "Niho", "Takasaki", "Amano"] },
  Izumo: { lords: ["Amago", "Uyama", "Tachihara", "Yamanaka"],
    samurai: ["Kamei", "Ushio", "Mitoya", "Akana", "Tako", "Misawa", "Sada", "Kamo", "Ohara", "Akiage", "Yokomichi", "Moriwaki", "Kanbara", "Matsuyama", "Hashimoto", "Nakai"] },
  Bingo: { lords: ["Sugihara", "Wachi", "Hayashi", "Furuta"],
    samurai: ["Hosoya", "Ikuta", "Kubo", "Sera", "Sakata", "Mizoguchi", "Ishimoto", "Kakiuchi", "Mukai", "Nishiyama", "Tadokoro", "Oshima", "Fujii", "Nakayama", "Hamano", "Kaneda"] },
  Hoki: { lords: ["Nanjo", "Ogamo", "Yukimatsu", "Iwakura"],
    samurai: ["Kotani", "Ashida", "Mitsui", "Komori", "Kobayashi", "Muraoka", "Toda", "Ikegami", "Fujimoto", "Takagi", "Morita", "Sugimoto", "Kajiyama", "Nozaki", "Kusaka", "Yoshii"] },
  Bitchu: { lords: ["Mimura", "Sho", "Ueno", "Shimizu"],
    samurai: ["Nanba", "Kawamura", "Sumida", "Iwasaki", "Tokuda", "Yashiro", "Kurosaki", "Hamaguchi", "Uemura", "Kubota", "Hirota", "Yoshimura", "Noma", "Hiramatsu", "Terada", "Kitamura"] },
  Mimasaka: { lords: ["Kusakari", "Haga", "Tamai", "Takata"],
    samurai: ["Ikeuchi", "Funabashi", "Kawabe", "Mihara", "Nagata", "Asada", "Okuda", "Kuwabara", "Ueki", "Shimada", "Ishizaki", "Wakamatsu", "Kushida", "Tomoyasu", "Hagino", "Fukuda"] },
  Bizen: { lords: ["Uragami", "Ukita", "Matsuda", "Akashi"],
    samurai: ["Takeuchi", "Shimaura", "Nobuhara", "Oka", "Osafune", "Togawa", "Hanabusa", "Kakimi", "Nishimura", "Yamashita", "Kinoshita", "Hosoda", "Kurisu", "Ebara", "Sakurada", "Kanemoto"] },
  Inaba: { lords: ["Yamana", "Kakiya", "Odajima", "Noda"],
    samurai: ["Iwai", "Ishiguro", "Sakaguchi", "Kawanishi", "Tanabe", "Hosoi", "Kurimoto", "Saji", "Ueshima", "Nakao", "Yoshino", "Morioka", "Hanaoka", "Kitano", "Oshita", "Aoki"] },
  Harima: { lords: ["Akamatsu", "Kodera", "Bessho", "Kuroda"],
    samurai: ["Uno", "Kinugasa", "Kuriyama", "Nonomura", "Kanako", "Shiomi", "Kawabata", "Kamiyama", "Muramoto", "Kitajima", "Omori", "Nagasawa", "Hatta", "Kasuya", "Tsuji", "Arai"] },
  Tango: { lords: ["Isshiki", "Hosokawa", "Matsui", "Inokuma"],
    samurai: ["Ariyoshi", "Komiyama", "Yonemura", "Asao", "Kagami", "Iwata", "Nakazawa", "Hirabayashi", "Kumano", "Takano", "Imai", "Furuya", "Koizumi", "Ikejiri", "Matsuoka", "Hosono"] },
  Tamba: { lords: ["Hatano", "Akai", "Kawakatsu", "Kobori"],
    samurai: ["Utsu", "Ogino", "Nakanishi", "Kuwata", "Kitayama", "Hayami", "Kanzaki", "Sugiyama", "Takemura", "Ishibashi", "Tsunemi", "Komatsu", "Nishioka", "Shionoya", "Ichihashi", "Nishikawa"] },
  Settsu: { lords: ["Ikeda", "Araki", "Itami", "Ibaraki"],
    samurai: ["Nakagawa", "Wada", "Takayama", "Shichiri", "Shimozuma", "Miyake", "Nose", "Kawarabayashi", "Shiozawa", "Suita", "Yoshikawa", "Hirano", "Tsuchida", "Nakase", "Ishihara", "Kuwayama"] },
  Izumi: { lords: ["Miyoshi", "Atagi", "Shinohara", "Iwanari"],
    samurai: ["Taniwa", "Nakatani", "Kishimoto", "Hanada", "Maekawa", "Kanai", "Yasui", "Nishio", "Mizuta", "Hamaya", "Kanbayashi", "Nagatani", "Ishiyama", "Ohashi", "Tatsumi", "Hosaka"] },
  Kii: { lords: ["Hatakeyama", "Suzuki", "Yuasa", "Yukawa"],
    samurai: ["Tsuchibashi", "Horinouchi", "Tamaki", "Yamamoto", "Okazaki", "Shiozaki", "Mato", "Shirasaki", "Sumita", "Kusumoto", "Negoro", "Inada", "Matsumura", "Arita", "Miyagawa", "Kiyose"] },
  Yamato: { lords: ["Tsutsui", "Matsunaga", "Yagyu", "Tochi"],
    samurai: ["Shima", "Matsukura", "Ido", "Furuichi", "Hashio", "Nakabo", "Mochida", "Takada", "Uematsu", "Tsuge", "Sakamaki", "Yoshimizu", "Okuno", "Miwa", "Takaichi", "Hosokura"] },
  Omi: { lords: ["Rokkaku", "Azai", "Kyogoku", "Gamo"],
    samurai: ["Todo", "Akao", "Miyabe", "Kaiho", "Isono", "Atsuji", "Endo", "Mikumo", "Ishida", "Kutsuki", "Shindo", "Mabuchi", "Wakisaka", "Katagiri", "Otani", "Kunitomo"] },
  Ise: { lords: ["Kitabatake", "Kanbe", "Seki", "Kizukuri"],
    samurai: ["Chigusa", "Kusu", "Kumozu", "Takigawa", "Kuki", "Tamaru", "Kiyama", "Okumura", "Nakagami", "Yanase", "Kogure", "Kitaoka", "Oya", "Tsujimura", "Watarai", "Arakida"] },
  Echizen: { lords: ["Asakura", "Shibata", "Maeba", "Makara"],
    samurai: ["Kawai", "Horie", "Uozumi", "Yamazaki", "Kimura", "Mukoyama", "Shimoyama", "Ozawa", "Nakane", "Higuchi", "Kitazume", "Sekiguchi", "Ishimaru", "Tadano", "Yuzawa", "Kuze"] },
  Mino: { lords: ["Saito", "Toki", "Oda", "Ando"],
    samurai: ["Akechi", "Takenaka", "Hachiya", "Hineno", "Ujiie", "Nagai", "Fuwa", "Nagaya", "Hasegawa", "Sakuma", "Murai", "Ikoma", "Niwa", "Hirate", "Kajikawa", "Hori"] },
  Mikawa: { lords: ["Tokugawa", "Kira", "Okudaira", "Suganuma"],
    samurai: ["Sakai", "Honda", "Hattori", "Sakakibara", "Ishikawa", "Torii", "Watanabe", "Okubo", "Mizuno", "Natsume", "Itakura", "Hiraiwa", "Matsudaira", "Abe", "Aoyama", "Okochi"] },
  Kaga: { lords: ["Togashi", "Maeda", "Cho", "Yusa"],
    samurai: ["Nukui", "Yokoyama", "Sugiura", "Futamura", "Shinoda", "Kamio", "Kishida", "Kawagishi", "Kazama", "Kitaura", "Kida", "Narumi", "Matsudo", "Minami", "Oiwa", "Terashima"] },
  Hida: { lords: ["Anegakoji", "Ema", "Kanamori", "Uchigashima"],
    samurai: ["Furukawa", "Ushimaru", "Mizushima", "Oyagi", "Nishikata", "Yamashina", "Mitsuki", "Kamioka", "Nagura", "Toya", "Kaneyama", "Tanimura", "Kuraoka", "Hasama", "Shiraki", "Ogiwara"] },
  Etchu: { lords: ["Jinbo", "Shiina", "Sassa", "Terasaki"],
    samurai: ["Yoshie", "Nishijima", "Kobe", "Tsuzuki", "Ninose", "Iwase", "Hasuike", "Imaizumi", "Shiraishi", "Oshiro", "Unoki", "Nakada", "Kanno", "Kumagaya", "Hirabe", "Moroto"] },
  Shinano: { lords: ["Murakami", "Ogasawara", "Suwa", "Sanada"],
    samurai: ["Takanashi", "Yazawa", "Yamaura", "Takato", "Kiso", "Oi", "Nishina", "Mochizuki", "Yoda", "Unno", "Nezu", "Hoshina", "Tomono", "Kasahara", "Fujisawa", "Chino"] },
  Totomi: { lords: ["Ii", "Iio", "Osawa", "Kuno"],
    samurai: ["Matsushita", "Nakano", "Kondo", "Okuyama", "Asahina", "Kamiya", "Hamana", "Hotta", "Mikami", "Morimura", "Shibahara", "Tsukada", "Kawamoto", "Yokoi", "Ishigaki", "Harukawa"] },
  Suruga: { lords: ["Imagawa", "Okabe", "Katsurayama", "Udono"],
    samurai: ["Ihara", "Otazu", "Okitsu", "Yui", "Fujieda", "Seta", "Yasuhara", "Kuramochi", "Nishigori", "Tokura", "Sawada", "Takenouchi", "Tsuruta", "Kuboya", "Ichiba", "Hasebe"] },
  Izu: { lords: ["Kano", "Egawa", "Yamaki", "Kudo"],
    samurai: ["Kaminaga", "Iwashita", "Tsuchiyama", "Kanaya", "Matsuzaki", "Akazawa", "Kurosawa", "Uchiura", "Sugisawa", "Hirata", "Kawazu", "Kinomiya", "Hanzawa", "Nagahama", "Suzaki", "Tagata"] },
  Kai: { lords: ["Takeda", "Anayama", "Oyamada", "Obu"],
    samurai: ["Baba", "Yamagata", "Kosaka", "Itagaki", "Amari", "Hara", "Tsuchiya", "Akiyama", "Obata", "Morozumi", "Saegusa", "Komai", "Hajikano", "Atobe", "Nagasaka", "Tada"] },
  Sagami: { lords: ["Hojo", "Miura", "Daidoji", "Toyama"],
    samurai: ["Ishimaki", "Fuma", "Tame", "Ebina", "Kaneko", "Hayakawa", "Sone", "Mamiya", "Iizuka", "Shinjo", "Yamakado", "Aikawa", "Hirayama", "Fukasawa", "Senda", "Odaira"] },
  Echigo: { lords: ["Uesugi", "Nagao", "Naoe", "Kakizaki"],
    samurai: ["Honjo", "Irobe", "Kojima", "Usami", "Jojo", "Amakasu", "Kitajo", "Yasuda", "Nakajo", "Ayukawa", "Takenomata", "Yamayoshi", "Sanbonji", "Matsumoto", "Mizuhara", "Kamijo"] },
  Kozuke: { lords: ["Nagano", "Yura", "Numata", "Akabori"],
    samurai: ["Usui", "Kamiizumi", "Ogo", "Tomioka", "Kiryu", "Nitta", "Ishikura", "Yokose", "Sano", "Oyama", "Nasu", "Mibu", "Fujita", "Hanawa", "Uehara", "Shibukawa"] },
  Musashi: { lords: ["Ota", "Narita", "Oishi", "Toyoshima"],
    samurai: ["Edo", "Kawagoe", "Hiki", "Inomata", "Murayama", "Shibusawa", "Ichinomiya", "Ishizuka", "Hanazono", "Kokubu", "Kanegasaki", "Takahata", "Shimokawa", "Sakado", "Kitami", "Kurihashi"] },
  Shimosa: { lords: ["Chiba", "Satomi", "Yuki", "Kozaki"],
    samurai: ["Kashiwagi", "Osuga", "Isobe", "Kawaguchi", "Takiguchi", "Hanyu", "Shoji", "Moriya", "Nagashima", "Kuroko", "Funahashi", "Hasunuma", "Sugita", "Ikebe", "Unami", "Matsuzawa"] },
  Hitachi: { lords: ["Satake", "Daijo", "Tagaya", "Kasama"],
    samurai: ["Tsukahara", "Kashima", "Makabe", "Shida", "Ishigami", "Yamakawa", "Yamao", "Okami", "Ebata", "Tamatsukuri", "Namekata", "Kurita", "Haruta", "Kozuka", "Fujinami", "Sezaki"] },
  Mutsu: { lords: ["Date", "Nanbu", "Ashina", "Soma"],
    samurai: ["Katakura", "Oniniwa", "Rusu", "Hasekura", "Kasai", "Shiroishi", "Tamura", "Tsugaru", "Osaki", "Kunohe", "Iwaki", "Shirakawa", "Moniwa", "Waga", "Hienuki", "Hachinohe"] },
  Dewa: { lords: ["Mogami", "Daihoji", "Akita", "Onodera"],
    samurai: ["Tozawa", "Rokugo", "Nikaho", "Tendo", "Nobezawa", "Sagae", "Shiratori", "Tateoka", "Higashine", "Yashima", "Takeshita", "Yamagishi", "Kurisawa", "Asahi", "Sakegawa", "Sasaki"] },
};

/** Whether a name is one of the houses', in any province, whatever its case. */
const all = new Set(Object.values(houses).flatMap(s => [...s.lords, ...s.samurai]).map(n => n.toLowerCase()));
export const historical = (name: string) => all.has(name.toLowerCase());

/**
 * The houses' men, and their sons. The first twelve begin a world as they always have, so its first men are named alike for the
 * same seed. Their names are those of the period's common men and of its samurai, without any that belonged to somebody famous.
 */
export const given = ["Hideo", "Jiro", "Katsumi", "Masato", "Nobu", "Osamu", "Ryota", "Saburo", "Takeo", "Yasuke", "Kenji", "Isamu"];
export const moreGiven = ["Akira", "Daigo", "Goro", "Haruki", "Ichiro", "Kazuo", "Makoto", "Noboru", "Shiro", "Tadashi", "Tetsuo", "Yoshi",
  "Taro", "Hachiro", "Kuro", "Juro", "Shichiro", "Rokuro", "Yoichi", "Hikoemon", "Kiemon", "Ukon", "Gonbei", "Heizo", "Jinnai",
  "Kyuzo", "Mataemon", "Mohei", "Sahei", "Shinza", "Tahei", "Tozaburo", "Yashichi", "Zenzaburo", "Denbei", "Ihei",
  "Kihei", "Kyubei", "Rihei", "Seibei", "Sukezaemon", "Tasuke", "Uemon", "Yaheiji",
  "Akitsuna", "Chikamasa", "Fusanori", "Hidetsugu", "Hiromori", "Iemori", "Kagemochi", "Katsutoshi", "Kiyonaga",
  "Masatsugu", "Michitaka", "Mochitada", "Naokata", "Nobukado",
  "Norimitsu", "Sadamune", "Sanetaka", "Shigenari", "Sukenobu",
  "Tokitada", "Ujinori", "Yorimasa",
  "Akimitsu", "Hideharu", "Shigetomo",
  "Tomonobu", "Yasutoshi", "Yoshinari", "Sadayuki", "Takanori", "Tsunemasa", "Masazumi",
  "Morimasa", "Sumiyoshi", "Tadamasa", "Hiromasa",
  "Motokiyo", "Nobuaki", "Tadanori", "Harumasa", "Kunitsuna", "Masatoshi", "Naoyuki", "Shigemasa", "Tomoyuki",
  "Akinori", "Mitsuyoshi", "Nagatsune", "Nobuyasu", "Sadatsuna", "Takamasa", "Toshimitsu", "Yoshimune",
  "Akimasa", "Kagenori", "Masahide", "Nagatoshi", "Nobumori", "Okitsugu", "Shigetada", "Tadayoshi", "Yasumori",
  "Chikayoshi", "Fusatsuna", "Harukage", "Kiyotada", "Masamori", "Mitsutoshi", "Nagakiyo", "Sadakatsu", "Tadahisa",
  "Tsunetada", "Yasunaga", "Hidekatsu", "Mitsutada", "Naotaka", "Nobutaka", "Shigeharu"];
/** The houses' wives and daughters. */
export const women = ["Akiko", "Chiyo", "Fumi", "Hana", "Ine", "Kiku", "Masa", "Natsu", "Oto", "Sato", "Tama",
  "Aya", "Chiyome", "Fuku", "Haru", "Hatsu", "Ichi", "Kame", "Kaya", "Kiyo", "Koma", "Matsu", "Mitsu", "Nene", "Nui", "Ran",
  "Sen", "Shino", "Suzu", "Take", "Tatsu", "Tome", "Tora", "Tsuru", "Ume", "Yae", "Ai", "Asa", "Fusa", "Kayo", "Kino",
  "Nami", "Rin", "Sayo", "Shizu", "Sode", "Taki", "Teru", "Toku", "Tsuya", "Yasu", "Yomogi", "Kozue", "Mizu", "Sachi", "Kaede"];
