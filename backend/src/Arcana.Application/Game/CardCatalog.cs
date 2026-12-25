using Arcana.Domain.Common;

namespace Arcana.Application.Game;

// Card catalogue + deck composition for the Exploding Kittens variant.
//
// Two card groups:
//   - Action cards: shuffled into the draw pile and dealt to players.
//   - Defuse variants (the 5 "combo" defuses): dealt directly to each player
//     at start (one per player, random type). They are NEVER in the deck.
//     Players can stack 2/3/5 of any combination to trigger the combo rule.
//
// Combo rules (Exploding Kittens standard):
//   - 2 same defuse-variant: steal 1 random card from a target.
//     Target's hand is shown to the actor face-down; actor picks 1;
//     remaining cards go back to the target unchanged.
//   - 3 same defuse-variant: name a specific card; if target has it they
//     must give it; otherwise nothing happens.
//   - 5 of any defuse variants (any mix): pick 1 card from the discard pile.
//     Empty discard pile = no-op.
public static class CardCatalog
{
    public const string Bomb = "bomb";
    public const string Defuse = "defuse";
    public const string Attack = "attack";
    public const string Skip = "skip";
    public const string Favor = "favor";
    public const string Future = "future";
    public const string Shuffle = "shuffle";
    public const string Nope = "nope";

    public static readonly IReadOnlyList<string> ComboDefuses =
    [
        "ninja", "superman", "zombie", "robot", "hải-tặc"
    ];

    public static readonly IReadOnlyDictionary<string, string> Names = new Dictionary<string, string>
    {
        [Bomb] = "Bom",
        [Defuse] = "Cứu",
        [Attack] = "Tấn công",
        [Skip] = "Bỏ lượt",
        [Favor] = "Xin",
        [Future] = "Xem trước",
        [Shuffle] = "Xáo bài",
        [Nope] = "Cản",
        ["ninja"] = "Ninja",
        ["superman"] = "Siêu nhân",
        ["zombie"] = "Xác sống",
        ["robot"] = "Robot",
        ["hải-tặc"] = "Hải tặc",
    };

    public static bool IsComboDefuse(string key) => ComboDefuses.Contains(key);

    /// <summary>Returns true if the card is an action card (not bomb/defuse).</summary>
    public static bool IsActionCard(string key) =>
        key != Bomb && key != Defuse;

    /// <summary>Returns the action cards from a hand (non-bomb, non-defuse).</summary>
    public static IEnumerable<string> GetActionCards(IEnumerable<string> hand) =>
        hand.Where(IsActionCard);

    /// <summary>Returns the combo defuse cards from a hand.</summary>
    public static IEnumerable<string> GetComboDefuseCards(IEnumerable<string> hand) =>
        hand.Where(IsComboDefuse);

    /// <summary>
    /// Cards exposed to the player for "name any card" combos (3-same).
    /// Excludes bomb + back (back is not a real card; bomb is hidden from
    /// the public catalogue since nobody "wants" it).
    /// </summary>
    public static readonly IReadOnlyList<string> PublicCardKeys =
    [
        Attack, Skip, Favor, Future, Shuffle, Nope,
        "ninja", "superman", "zombie", "robot", "hải-tặc",
        Defuse,
    ];

    /// <summary>
    /// Build the full set of cards BEFORE dealing and BEFORE inserting bombs.
    /// Card counts for N players (per the user-confirmed spec):
    ///   Bombs       = N - 1   (the last survivor dodges all)
    ///   Future      = N
    ///   Defuse      = N + 1   (plain "defuse" — 1 dealt to each player, 1 leftover)
    ///   Each combo defuse variant (ninja, hải-tặc, robot, superman, zombie)
    ///               = N - 1   (5 distinct types, so 2/3-same and 5-different combos
    ///                          are always playable at every player count)
    ///   Attack / Favor / Skip / Shuffle = N - 1
    ///   Nope        = N
    ///   Total       = 2N - 1 + N + (N + 1) + 5(N - 1) + 4(N - 1) + N
    ///               = 13N - 9
    /// </summary>
    public static List<string> BuildDeck(int playerCount)
    {
        if (playerCount < 2) playerCount = 2;
        if (playerCount > 8) playerCount = 8;

        var deck = new List<string>();

        // Bombs separated out — they're inserted AFTER the rest is shuffled
        // and dealt. BuildDeck returns the deck without bombs; StartGame
        // takes bombs from here and stashes them aside.
        var bombCount = playerCount - 1;
        for (var i = 0; i < bombCount; i++) deck.Add(Bomb);

        // N copies each for these "common" action cards.
        AddCopies(deck, Future, playerCount);
        AddCopies(deck, Nope, playerCount);

        // N + 1 plain Defuse cards: N dealt to players first, 1 leftover that
        // can land in anyone's 4-card deal.
        AddCopies(deck, Defuse, playerCount + 1);

        // N - 1 copies each for the "consumable" action cards.
        AddCopies(deck, Attack, playerCount - 1);
        AddCopies(deck, Favor, playerCount - 1);
        AddCopies(deck, Shuffle, playerCount - 1);
        AddCopies(deck, Skip, playerCount - 1);

        // Every one of the 5 combo defuse variants has N - 1 copies.
        // This makes same-type 2/3-same combos and 5-different combos
        // achievable at every supported player count.
        // Indexed loop over the 5 distinct combo variants.
        for (var i = 0; i < ComboDefuses.Count; i++)
            AddCopies(deck, ComboDefuses[i], playerCount - 1);

        return deck;
    }

    private static void AddCopies(List<string> deck, string key, int count)
    {
        for (var i = 0; i < count; i++) deck.Add(key);
    }

    /// <summary>
    /// Roll a random defuse-variant for a player's starting hand.
    /// </summary>
    public static string RollDefuseVariant()
    {
        var i = Random.Shared.Next(ComboDefuses.Count);
        return ComboDefuses[i];
    }

    /// <summary>
    /// Detect the highest combo the actor can play from their hand.
    /// Returns null if no combo is possible.
    /// Combo precedence: 5-different > 3-same-identical > 2-same-identical.
    ///
    /// Per the user-confirmed spec:
    ///   - 2 same = 2 cards of the SAME combo type
    ///   - 3 same = 3 cards of the SAME combo type
    ///   - 5 different = 5 distinct combo types (one of each)
    /// Single combo cards have no standalone effect.
    /// </summary>
    public static ComboKind? DetectCombo(IReadOnlyList<string> hand, int playerCount = 5)
    {
        // playerCount is intentionally unused: combo detection is invariant
        // to player count (same-type requirement holds at every table size).
        // Kept in the signature for call-site compatibility/tests.
        _ = playerCount;
        var distinctComboTypes = ComboDefuses.Count(v => hand.Contains(v));
        // 5 different combo types, checked first so it takes precedence.
        if (distinctComboTypes >= 5) return ComboKind.FiveAny;
        foreach (var v in ComboDefuses)
        {
            if (hand.Count(c => c == v) >= 3) return ComboKind.ThreeSame;
        }
        foreach (var v in ComboDefuses)
        {
            if (hand.Count(c => c == v) >= 2) return ComboKind.TwoSame;
        }
        return null;
    }

    public static void ValidateHandCard(IReadOnlyList<string> hand, string cardKey)
    {
        if (!hand.Contains(cardKey))
            throw new DomainException("card_not_in_hand", "Bạn không có lá bài này trên tay.");
    }
}

public enum ComboKind { TwoSame, ThreeSame, FiveAny }
