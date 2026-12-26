using Arcana.Application.Game;
using Arcana.Domain.Common;

namespace Arcana.UnitTests.Game;

/// <summary>
/// Deep-automation invariants for <see cref="CardCatalog"/>, exercised by the
/// scheduled 5-day workflow. These lock deck-composition arithmetic and
/// combo-detection precedence so a regression in either file fails loudly
/// long before it reaches a live game.
/// </summary>
public class DeepAutomationCardCatalogTests
{
    [Theory]
    [InlineData(2, 17)]
    [InlineData(3, 30)]
    [InlineData(4, 43)]
    [InlineData(5, 56)]
    [InlineData(6, 69)]
    [InlineData(8, 95)]
    public void BuildDeck_TotalMatchesFormula(int players, int expected)
    {
        // Formula documented in CardCatalog: 13N - 9 (bombs included).
        Assert.Equal(expected, CardCatalog.BuildDeck(players).Count);
        Assert.Equal(13 * players - 9, CardCatalog.BuildDeck(players).Count);
    }

    [Theory]
    [InlineData(0)]
    [InlineData(1)]
    [InlineData(-5)]
    public void BuildDeck_ClampsBelowTwoPlayers(int players)
    {
        Assert.Equal(CardCatalog.BuildDeck(2).Count, CardCatalog.BuildDeck(players).Count);
    }

    [Theory]
    [InlineData(9)]
    [InlineData(100)]
    public void BuildDeck_ClampsAboveEightPlayers(int players)
    {
        Assert.Equal(CardCatalog.BuildDeck(8).Count, CardCatalog.BuildDeck(players).Count);
    }

    [Fact]
    public void BuildDeck_BombCountIsPlayersMinusOne()
    {
        foreach (var n in new[] { 2, 3, 5, 8 })
        {
            var deck = CardCatalog.BuildDeck(n);
            Assert.Equal(n - 1, deck.Count(c => c == CardCatalog.Bomb));
        }
    }

    [Fact]
    public void BuildDeck_PerCardCountsMatchSpec()
    {
        const int n = 4;
        var deck = CardCatalog.BuildDeck(n);

        Assert.Equal(n, deck.Count(c => c == CardCatalog.Future));
        Assert.Equal(n, deck.Count(c => c == CardCatalog.Nope));
        Assert.Equal(n + 1, deck.Count(c => c == CardCatalog.Defuse));
        Assert.Equal(n - 1, deck.Count(c => c == CardCatalog.Attack));
        Assert.Equal(n - 1, deck.Count(c => c == CardCatalog.Favor));
        Assert.Equal(n - 1, deck.Count(c => c == CardCatalog.Shuffle));
        Assert.Equal(n - 1, deck.Count(c => c == CardCatalog.Skip));
        foreach (var variant in CardCatalog.ComboDefuses)
            Assert.Equal(n - 1, deck.Count(c => c == variant));
    }

    [Fact]
    public void BuildDeck_OnlyContainsCataloguedKeys()
    {
        var known = new HashSet<string>(CardCatalog.Names.Keys);
        var deck = CardCatalog.BuildDeck(5);
        Assert.All(deck, c => Assert.Contains(c, known));
    }

    [Fact]
    public void DetectCombo_FiveDifferentBeatsPairsAndTriples()
    {
        var hand = new List<string>
        {
            "ninja", "ninja", "ninja", // triple present
            "superman", "zombie", "robot", "hải-tặc",
        };
        Assert.Equal(ComboKind.FiveAny, CardCatalog.DetectCombo(hand, 5));
    }

    [Fact]
    public void DetectCombo_ThreeSameBeatsTwoSame()
    {
        var hand = new List<string> { "ninja", "ninja", "ninja", "robot", "robot" };
        Assert.Equal(ComboKind.ThreeSame, CardCatalog.DetectCombo(hand, 5));
    }

    [Theory]
    [InlineData("ninja")]
    [InlineData("superman")]
    [InlineData("zombie")]
    [InlineData("robot")]
    [InlineData("hải-tặc")]
    public void DetectCombo_TwoSameDetectedForEveryVariant(string variant)
    {
        Assert.Equal(ComboKind.TwoSame, CardCatalog.DetectCombo([variant, variant], 3));
    }

    [Fact]
    public void DetectCombo_NoComboForSingleOrMixedSingles()
    {
        Assert.Null(CardCatalog.DetectCombo(["ninja"], 5));
        Assert.Null(CardCatalog.DetectCombo(["ninja", "superman"], 5));
        Assert.Null(CardCatalog.DetectCombo([], 5));
        Assert.Null(CardCatalog.DetectCombo(["skip", "attack", "future"], 5));
    }

    [Fact]
    public void DetectCombo_IndependentOfPlayerCount()
    {
        var hand = new List<string> { "robot", "robot" };
        foreach (var n in new[] { 2, 3, 5, 8 })
            Assert.Equal(ComboKind.TwoSame, CardCatalog.DetectCombo(hand, n));
    }

    [Fact]
    public void DetectCombo_NonComboCardsDoNotFormCombos()
    {
        // Two identical action cards are NOT a steal combo.
        Assert.Null(CardCatalog.DetectCombo(["skip", "skip"], 5));
        Assert.Null(CardCatalog.DetectCombo(["defuse", "defuse", "defuse"], 5));
        Assert.Null(CardCatalog.DetectCombo(["bomb", "bomb"], 5));
    }

    [Fact]
    public void ValidateHandCard_ThrowsCardNotInHand_WhenMissing()
    {
        var ex = Assert.Throws<DomainException>(() =>
            CardCatalog.ValidateHandCard(["skip"], "attack"));
        Assert.Equal("card_not_in_hand", ex.Code);
    }

    [Fact]
    public void ValidateHandCard_Passes_WhenPresent()
    {
        CardCatalog.ValidateHandCard(["skip", "attack"], "attack");
        CardCatalog.ValidateHandCard(["skip", "attack"], "skip");
    }

    [Fact]
    public void RollDefuseVariant_AlwaysReturnsCataloguedVariant()
    {
        for (var i = 0; i < 200; i++)
            Assert.Contains(CardCatalog.RollDefuseVariant(), CardCatalog.ComboDefuses);
    }

    [Fact]
    public void Catalog_PublicKeysNeverExposeBombOrBack()
    {
        Assert.DoesNotContain(CardCatalog.Bomb, CardCatalog.PublicCardKeys);
        Assert.DoesNotContain("back", CardCatalog.PublicCardKeys);
        Assert.Equal(12, CardCatalog.PublicCardKeys.Count);
    }

    [Fact]
    public void Catalog_ActionClassification()
    {
        Assert.True(CardCatalog.IsActionCard("skip"));
        Assert.False(CardCatalog.IsActionCard(CardCatalog.Bomb));
        Assert.False(CardCatalog.IsActionCard(CardCatalog.Defuse));
        Assert.All(CardCatalog.ComboDefuses, v => Assert.True(CardCatalog.IsComboDefuse(v)));
        Assert.False(CardCatalog.IsComboDefuse("skip"));
        Assert.False(CardCatalog.IsComboDefuse("defuse"));
    }
}
