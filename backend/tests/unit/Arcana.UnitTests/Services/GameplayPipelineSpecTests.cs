using Arcana.Application.Abstractions;
using Arcana.Application.Game;
using Arcana.Application.Services;
using Arcana.Domain.Entities;
using Arcana.Domain.Enums;
using Arcana.Infrastructure;
using Arcana.Infrastructure.Repositories;

namespace Arcana.UnitTests.Services;

/// <summary>
/// Locked regression suite for the exact gameplay pipeline confirmed by the user.
/// Every test here encodes the spec literally; implementation must satisfy all of
/// them without modifying this file (Step 7 freeze).
/// </summary>
public class GameplayPipelineSpecTests
{
    private readonly InMemoryRoomRepository _repo = new();
    private readonly FakeBroadcaster _broadcaster = new();
    private readonly InMemoryTurnClockRegistry _turnClock = new();
    private readonly InMemoryNopeWindowRegistry _nopeWindow = new();
    private readonly FuturePeekRegistry _futurePeek = new();
    private static readonly string[] expected = ["attack", "skip", "favor"];
    private static readonly string[] expectedArray = ["favor", "skip"];

    private GameService CreateService() =>
        new(_repo, _repo, _broadcaster, _turnClock, _nopeWindow, _futurePeek);

    private async Task<Room> SeedRoomAsync(int playerCount)
    {
        var room = new Room
        {
            Id = "room-1",
            Code = "ABC234",
            HostId = "m1",
            HostName = "Player1",
            Status = RoomStatus.Waiting,
            MaxPlayers = 8,
        };
        for (var i = 1; i <= playerCount; i++)
            room.Members.Add(new RoomMember
            {
                Id = $"m{i}",
                Name = $"Player{i}",
                IsHost = i == 1,
                IsReady = i == 1,
            });
        await _repo.CreateAsync(room);
        return room;
    }

    private async Task<Room> StartAsync(int playerCount, string? firstPlayerId = null,
        List<string>? customDeck = null, Dictionary<string, List<string>>? customHands = null)
    {
        await SeedRoomAsync(playerCount);
        return await CreateService().StartGameAsync(
            "room-1", "m1",
            customHands: customHands,
            firstPlayerId: firstPlayerId,
            customDeck: customDeck,
            disableBotService: true);
    }

    // ── T1: deck composition ──────────────────────────────────────────

    [Theory]
    [InlineData(3, 10)]
    [InlineData(4, 15)]
    [InlineData(5, 20)]
    [InlineData(7, 30)]
    public void BuildDeck_HasNMinusOneOfEveryComboType(int playerCount, int expectedTotal)
    {
        var deck = CardCatalog.BuildDeck(playerCount);
        Assert.Equal(expectedTotal, deck.Count(CardCatalog.IsComboDefuse));
        foreach (var variant in CardCatalog.ComboDefuses)
            Assert.Equal(playerCount - 1, deck.Count(c => c == variant));
    }

    [Theory]
    [InlineData(3)]
    [InlineData(5)]
    [InlineData(7)]
    public void BuildDeck_Defuse_IsExactlyNPlusOne_PlainDefuse(int playerCount)
    {
        var deck = CardCatalog.BuildDeck(playerCount);
        Assert.Equal(playerCount + 1, deck.Count(c => c == CardCatalog.Defuse));
    }

    [Theory]
    [InlineData(3, 30)]
    [InlineData(4, 43)]
    [InlineData(5, 56)]
    public void BuildDeck_TotalCount_MatchesSpec(int playerCount, int expected)
    {
        var deck = CardCatalog.BuildDeck(playerCount);
        Assert.Equal(expected, deck.Count);
    }

    // ── T2: combo detection ───────────────────────────────────────────

    [Theory]
    [InlineData(3)]
    [InlineData(4)]
    [InlineData(5)]
    [InlineData(7)]
    public void DetectCombo_TwoSame_RequiresIdenticalType_AtEveryPlayerCount(int playerCount)
    {
        Assert.Equal(ComboKind.TwoSame, CardCatalog.DetectCombo(["ninja", "ninja"], playerCount));
        Assert.Null(CardCatalog.DetectCombo(["ninja", "robot"], playerCount));
    }

    [Theory]
    [InlineData(3)]
    [InlineData(4)]
    [InlineData(5)]
    [InlineData(7)]
    public void DetectCombo_ThreeSame_RequiresIdenticalType_AtEveryPlayerCount(int playerCount)
    {
        Assert.Equal(ComboKind.ThreeSame, CardCatalog.DetectCombo(["ninja", "ninja", "ninja"], playerCount));
        Assert.Equal(ComboKind.TwoSame, CardCatalog.DetectCombo(["ninja", "ninja", "robot"], playerCount));
    }

    [Fact]
    public void DetectCombo_FiveAny_RequiresFiveDifferentTypes()
    {
        var distinct = CardCatalog.ComboDefuses.ToList();
        Assert.Equal(ComboKind.FiveAny, CardCatalog.DetectCombo(distinct, 5));
        Assert.Equal(ComboKind.ThreeSame, CardCatalog.DetectCombo(
            ["ninja", "ninja", "ninja", "robot", "zombie"], 5));
    }

    // ── T3: Nope window = 5s ──────────────────────────────────────────

    [Fact]
    public void NopeWindowSeconds_IsFive()
    {
        Assert.Equal(5, GameService.NopeWindowSeconds);
    }

    [Fact]
    public void FuturePeekSeconds_IsThree()
    {
        Assert.Equal(3, GameService.FuturePeekSeconds);
    }

    // ── T4: Future peek = next 3 cards in draw order ──────────────────

    [Fact]
    public async Task Future_ShowsNextThreeCardsInExactDrawOrder()
    {
        // customDeck is "top first"; storage reverses it so DrawCardAsync ([^1]) draws top first.
        var deck = new List<string> { "attack", "skip", "favor", "shuffle", "future" };
        await SeedRoomAsync(3);
        var service = CreateService();
        var room = await service.StartGameAsync("room-1", "m1",
            customDeck: deck, dealCards: false, disableBotService: true);
        var gs = room.GameState!;
        gs.Hands["m1"] = ["future"];
        gs.CurrentTurnMemberId = "m1";
        gs.TurnStartedAt = DateTime.UtcNow;
        gs.ClientReady = true;

        var res = await service.PlayCardAsync("room-1", "m1", CardCatalog.Future, null, null, null);
        Assert.Equal(expected, res.FuturePeek);
        Assert.Equal(expected, res.Room.GameState!.FuturePeek);
    }

    [Fact]
    public async Task Future_ResolvesAfterNopeWindow_WithoutAdvancingTurn()
    {
        var deck = new List<string> { "attack", "skip", "favor", "nope", "future" };
        await SeedRoomAsync(3);
        var service = CreateService();
        var room = await service.StartGameAsync("room-1", "m1",
            customDeck: deck, dealCards: false, disableBotService: true);
        var gs = room.GameState!;
        gs.Hands["m1"] = ["future"];
        gs.Hands["m2"] = ["nope"];
        gs.CurrentTurnMemberId = "m1";
        gs.TurnStartedAt = DateTime.UtcNow;
        gs.ClientReady = true;

        var played = await service.PlayCardAsync("room-1", "m1", CardCatalog.Future, null, null, null);
        Assert.NotNull(played.Room.GameState!.PendingAction);

        // m2 nopes; odd chain → Future cancelled, refunded, no peek, no turn advance.
        var noped = await service.ChainNopeAsync("room-1", "m2");
        Assert.Single(noped.Room.GameState!.PendingAction!.NopeChain);

        // Force expiry past 5s by backdating CreatedAt on the authoritative room.
        var pendingRoom = await service.LoadPlayingRoomAsync("room-1", default);
        pendingRoom.GameState!.PendingAction!.CreatedAt = DateTime.UtcNow.AddSeconds(-6);
        await _repo.UpdateGameStateAsync("room-1", pendingRoom.GameState, null);
        await service.ResolveExpiredNopeAsync("room-1");
        var afterCancel = (await service.LoadPlayingRoomAsync("room-1", default)).GameState!;
        Assert.Null(afterCancel.FuturePeek);
        // Cancelled Future card lands in the discard pile (never bounced back).
        Assert.Contains("future", afterCancel.DiscardPile);
        Assert.DoesNotContain("future", afterCancel.Hands["m1"]);
        Assert.Equal("m1", afterCancel.CurrentTurnMemberId);
    }

    // ── T5: dealing protocol & exact deck order ───────────────────────

    [Theory]
    [InlineData(3, 2)]
    [InlineData(4, 3)]
    [InlineData(5, 4)]
    [InlineData(7, 6)]
    public async Task StartGame_DealsOneDefuseEach_AndKeepsExactlyNMinusOneBombsInDeck(
        int playerCount, int expectedBombs)
    {
        var room = await StartAsync(playerCount);
        var gs = room.GameState!;
        Assert.Equal(expectedBombs, gs.Deck.Count(c => c == CardCatalog.Bomb));
        Assert.Equal(0, gs.Hands.Values.Sum(h => h.Count(c => c == CardCatalog.Bomb)));
        foreach (var hand in gs.Hands.Values)
        {
            Assert.Equal(5, hand.Count);
            // Exactly one defuse-class card per player (plain defuse or combo variant).
            Assert.Equal(1, hand.Count(c => c == CardCatalog.Defuse || CardCatalog.IsComboDefuse(c)));
        }
        // One leftover defuse stays in the deck, plus the 5 combo variants
        // (N-1 copies each) that also count as "cứu" for defusing a bomb.
        Assert.Contains(gs.Deck, c => c == CardCatalog.Defuse || CardCatalog.IsComboDefuse(c));
        var allDefuses = gs.Deck.Concat(gs.Hands.Values.SelectMany(h => h))
            .Count(c => c == CardCatalog.Defuse || CardCatalog.IsComboDefuse(c));
        Assert.Equal(playerCount + 5 * (playerCount - 1) + 1, allDefuses);
    }

    [Fact]
    public async Task StartGame_NormalDeal_DeckOrderMatchesDrawOrder()
    {
        var room = await StartAsync(5);
        var gs = room.GameState!;
        var service = CreateService();
        var m1 = gs.CurrentTurnMemberId;
        var expectedNext = gs.Deck[^1];
        var drawn = await service.DrawCardAsync("room-1", m1);
        Assert.Equal(expectedNext, drawn.DrawnCardKey);
        if (expectedNext != CardCatalog.Bomb)
            Assert.Contains(expectedNext, (await service.LoadPlayingRoomAsync("room-1", default)).GameState!.Hands[m1]);
    }

    // ── T6: bomb 3s reveal / defuse / death ───────────────────────────

    [Fact]
    public async Task BombDrawn_WithDefuse_StopsChain_AndRequiresDefuse()
    {
        // Deck top (slot 1) is bomb, followed by skip & favor.
        var deck = new List<string> { "bomb", "skip", "favor" };
        await SeedRoomAsync(3);
        var service = CreateService();
        var room = await service.StartGameAsync("room-1", "m1",
            customDeck: deck, dealCards: false, disableBotService: true);
        var gs = room.GameState!;
        gs.Hands["m1"] = [CardCatalog.Defuse];
        gs.CurrentTurnMemberId = "m1";
        gs.AttackCounter = 2;
        gs.ClientReady = true;

        var drawn = await service.DrawCardAsync("room-1", "m1");
        Assert.Equal(CardCatalog.Bomb, drawn.DrawnCardKey);
        Assert.True(drawn.RequiresDefuse);
        Assert.True(drawn.Room.GameState!.BombRevealActive);
        // Remaining attack cards stay in the deck untouched.
        Assert.Equal(expectedArray, drawn.Room.GameState!.Deck);

        var defused = await service.UseDefuseAsync("room-1", "m1", 1);
        Assert.False(defused.Room.GameState!.BombRevealActive);
        Assert.Contains(CardCatalog.Defuse, defused.Room.GameState!.DiscardPile);
        Assert.Equal(0, defused.Room.GameState!.AttackCounter);
        Assert.NotEqual("m1", defused.Room.GameState!.CurrentTurnMemberId);
    }

    [Fact]
    public async Task BombDrawn_WithoutDefuse_Dies_HandAndBombToDiscard_TurnSkipped()
    {
        var deck = new List<string> { "bomb", "skip", "favor" };
        await SeedRoomAsync(3);
        var service = CreateService();
        var room = await service.StartGameAsync("room-1", "m1",
            customDeck: deck, dealCards: false, disableBotService: true);
        var gs = room.GameState!;
        gs.Hands["m1"] = ["attack"];
        gs.CurrentTurnMemberId = "m1";
        gs.AttackCounter = 2;
        gs.ClientReady = true;

        var drawn = await service.DrawCardAsync("room-1", "m1");
        var after = drawn.Room.GameState!;
        Assert.False(after.Alive["m1"]);
        Assert.False(after.Hands.ContainsKey("m1"));
        Assert.Contains(CardCatalog.Bomb, after.DiscardPile);
        Assert.Contains("attack", after.DiscardPile);
        Assert.NotEqual("m1", after.CurrentTurnMemberId);
        // Remaining attack draws stay in exact deck order.
        Assert.Equal(expectedArray, after.Deck);
        Assert.Equal(0, after.AttackCounter);
    }

    // ── T7: multi-draw sequential + Attack chaining / Skip ────────────

    [Fact]
    public async Task Attack_ChainsToThreeDraws_AndSkipReducesByOne()
    {
        var deck = new List<string> { "skip", "favor", "shuffle", "nope", "attack" };
        await SeedRoomAsync(3);
        var service = CreateService();
        var room = await service.StartGameAsync("room-1", "m1",
            customDeck: deck, dealCards: false, disableBotService: true);
        var gs = room.GameState!;
        gs.Hands["m1"] = [CardCatalog.Attack];
        gs.CurrentTurnMemberId = "m1";
        gs.ClientReady = true;

        var played = await service.PlayCardAsync("room-1", "m1", CardCatalog.Attack, null, null, null);
        Assert.NotNull(played.Room.GameState!.PendingAction);
        var pending1 = await service.LoadPlayingRoomAsync("room-1", default);
        pending1.GameState!.PendingAction!.CreatedAt = DateTime.UtcNow.AddSeconds(-6);
        await _repo.UpdateGameStateAsync("room-1", pending1.GameState, null);
        await service.ResolveExpiredNopeAsync("room-1");
        var afterAttack = (await service.LoadPlayingRoomAsync("room-1", default)).GameState!;
        Assert.Equal(2, afterAttack.AttackCounter);
        Assert.Equal("m2", afterAttack.CurrentTurnMemberId);

        // The service clones the GameState on each mutation, so reload the
        // authoritative room before setting up the next player's hand.
        var beforeSkipRoom = await service.LoadPlayingRoomAsync("room-1", default);
        beforeSkipRoom.GameState!.Hands["m2"] = [CardCatalog.Skip];
        await _repo.UpdateGameStateAsync("room-1", beforeSkipRoom.GameState, null);
        _ = await service.PlayCardAsync("room-1", "m2", CardCatalog.Skip, null, null, null);
        var pending2 = await service.LoadPlayingRoomAsync("room-1", default);
        pending2.GameState!.PendingAction!.CreatedAt = DateTime.UtcNow.AddSeconds(-6);
        await _repo.UpdateGameStateAsync("room-1", pending2.GameState, null);
        await service.ResolveExpiredNopeAsync("room-1");
        var afterSkip = (await service.LoadPlayingRoomAsync("room-1", default)).GameState!;
        Assert.Equal("m3", afterSkip.CurrentTurnMemberId);
        Assert.Equal(1, afterSkip.AttackCounter);

        var beforeChainRoom = await service.LoadPlayingRoomAsync("room-1", default);
        beforeChainRoom.GameState!.Hands["m3"] = [CardCatalog.Attack];
        await _repo.UpdateGameStateAsync("room-1", beforeChainRoom.GameState, null);
        _ = await service.PlayCardAsync("room-1", "m3", CardCatalog.Attack, null, null, null);
        var pending3 = await service.LoadPlayingRoomAsync("room-1", default);
        pending3.GameState!.PendingAction!.CreatedAt = DateTime.UtcNow.AddSeconds(-6);
        await _repo.UpdateGameStateAsync("room-1", pending3.GameState, null);
        await service.ResolveExpiredNopeAsync("room-1");
        var afterChain = (await service.LoadPlayingRoomAsync("room-1", default)).GameState!;
        Assert.Equal("m1", afterChain.CurrentTurnMemberId);
        Assert.Equal(2, afterChain.AttackCounter);
    }

    [Fact]
    public async Task MultiDraw_PullsSequentially_AndAdvancesWhenCounterHitsZero()
    {
        var deck = new List<string> { "skip", "favor", "future" };
        await SeedRoomAsync(3);
        var service = CreateService();
        var room = await service.StartGameAsync("room-1", "m1",
            customDeck: deck, dealCards: false, disableBotService: true);
        var gs = room.GameState!;
        gs.Hands["m1"] = [];
        gs.CurrentTurnMemberId = "m1";
        gs.AttackCounter = 2;
        gs.ClientReady = true;

        var first = await service.DrawCardAsync("room-1", "m1");
        Assert.Equal("skip", first.DrawnCardKey);
        Assert.True(first.RequiresMoreDraws);
        Assert.Equal(1, first.RemainingDraws);

        var second = await service.DrawCardAsync("room-1", "m1");
        Assert.Equal("favor", second.DrawnCardKey);
        Assert.Equal("m2", second.Room.GameState!.CurrentTurnMemberId);
        Assert.Equal(0, second.Room.GameState!.AttackCounter);
    }

    // ── T8/T9: UI performance & effects invariants ────────────────────

    // Resolve the repo root by walking up from the test output directory so
    // these file-based invariants pass on any dev machine or CI runner
    // (a hardcoded absolute path only worked on the original laptop).
    private static string FrontendSrc()
    {
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (dir is not null &&
               !File.Exists(Path.Combine(
                   dir.FullName, "frontend", "src", "pages", "styles", "game.css")))
        {
            dir = dir.Parent;
        }

        Assert.NotNull(dir);
        return Path.Combine(dir!.FullName, "frontend", "src");
    }

    private static string ReadFrontend(string relativePath) =>
        File.ReadAllText(Path.Combine(
            FrontendSrc(), relativePath.Replace('/', Path.DirectorySeparatorChar)));

    [Fact]
    public void GameCss_HasNoBlurFilters()
    {
        var css = ReadFrontend("pages/styles/game.css");
        Assert.DoesNotContain("blur(", css);
    }

    [Fact]
    public void GameCss_HasNoInfiniteDecorativeAnimations()
    {
        var css = ReadFrontend("pages/styles/game.css");
        Assert.DoesNotContain("infinite", css);
    }

    [Fact]
    public void AnimationsCss_HasNoBlurFilters()
    {
        var css = ReadFrontend("pages/styles/animations.css");
        Assert.DoesNotContain("blur(", css);
    }

    [Fact]
    public void LobbyPage_HidesRoomCodeUntilEyeToggle()
    {
        var jsx = ReadFrontend("pages/lobby/LobbyPage.jsx");
        // Hidden by default ("••••••"); the eye toggle reveals the real code.
        Assert.Contains("••••••", jsx);
        Assert.Contains("code-visibility", jsx);
        Assert.Contains("codeVisible", jsx);
    }
}
