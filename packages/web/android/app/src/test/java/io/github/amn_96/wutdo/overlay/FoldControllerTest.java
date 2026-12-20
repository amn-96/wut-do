// Copyright (c) 2026 Mert Aslantürk (Game Twin, GPL-3.0-or-later)
// Modified for WutDo, 2026-12-20: Java port of FoldControllerTest.kt scenarios against the trimmed controller.
package io.github.amn_96.wutdo.overlay;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import org.junit.Before;
import org.junit.Test;

/** The fold rule that matters most: the app is never backgrounded without a visible handle, since on the second screen nothing else brings it back. */
public class FoldControllerTest {

    private static class FakePlatform implements FoldPlatform {
        boolean overlaysAllowed = true;
        boolean handleShows = true;
        boolean moveToBackSucceeds = true;
        boolean appAlreadyInFront = false;
        boolean panelShows = true;
        boolean moveSucceeds = true;
        int mainDisplay = 0;
        List<Integer> displays = Arrays.asList(0, 4);
        final List<String> calls = new ArrayList<>();
        int handleDisplay = -1;
        int frontDisplay = -1;
        int movedTo = -1;

        @Override public int mainDisplayId() { return mainDisplay; }
        @Override public boolean canDrawOverlays() { return overlaysAllowed; }
        @Override public boolean showHandle(int displayId, float xFraction, float yFraction) {
            calls.add("showHandle");
            handleDisplay = displayId;
            return handleShows;
        }
        @Override public void hideHandle() { calls.add("hideHandle"); }
        @Override public boolean moveAppToBack() { calls.add("moveAppToBack"); return moveToBackSucceeds; }
        @Override public boolean bringAppToFront(int displayId) {
            calls.add("bringAppToFront");
            frontDisplay = displayId;
            return appAlreadyInFront;
        }
        @Override public int otherDisplayId(int currentDisplayId) {
            for (int id : displays) if (id != currentDisplayId) return id;
            return NO_DISPLAY;
        }
        @Override public boolean showPanel() { calls.add("showPanel"); return panelShows; }
        @Override public void hidePanel() { calls.add("hidePanel"); }
        @Override public void parkPanel() { calls.add("parkPanel"); }
        @Override public boolean moveToDisplay(int displayId) {
            calls.add("moveToDisplay");
            movedTo = displayId;
            if (moveSucceeds) handleDisplay = displayId;
            return moveSucceeds;
        }

        int count(String call) {
            int n = 0;
            for (String c : calls) if (c.equals(call)) n++;
            return n;
        }
    }

    private FakePlatform platform;
    private FoldController controller;
    private final List<String> events = new ArrayList<>();

    @Before
    public void setUp() {
        platform = new FakePlatform();
        controller = new FoldController(platform);
        controller.setListener(new FoldController.Listener() {
            @Override public void onFoldChanged(boolean folded) { events.add(folded ? "folded" : "unfolded"); }
            @Override public void onPanelChanged(boolean open) { events.add(open ? "panelShown" : "panelParked"); }
        });
    }

    private FoldController.FoldResult fold() {
        return controller.fold(0, 0.9f, 0.5f);
    }

    private FoldController.FoldResult foldAndClear() {
        FoldController.FoldResult outcome = fold();
        platform.calls.clear();
        events.clear();
        return outcome;
    }

    @Test
    public void foldShowsTheHandleBeforeBackgroundingTheApp() {
        assertEquals(FoldController.FoldResult.FOLDED, fold());
        assertEquals(Arrays.asList("showHandle", "moveAppToBack"), platform.calls);
        assertTrue(controller.isFolded());
        assertEquals(Arrays.asList("folded"), events);
    }

    @Test
    public void foldWithoutPermissionShowsNothing() {
        platform.overlaysAllowed = false;
        assertEquals(FoldController.FoldResult.PERMISSION_MISSING, fold());
        assertTrue(platform.calls.isEmpty());
        assertFalse(controller.isFolded());
    }

    @Test
    public void aHandleThatNeverAppearsMeansTheAppIsNotBackgrounded() {
        platform.handleShows = false;
        assertEquals(FoldController.FoldResult.HANDLE_FAILED, fold());
        assertEquals(0, platform.count("moveAppToBack"));
        assertFalse(controller.isFolded());
    }

    @Test
    public void aFailedMoveToBackTakesTheHandleDownAndLeavesFoldingPossible() {
        platform.moveToBackSucceeds = false;
        assertEquals(FoldController.FoldResult.HANDLE_FAILED, fold());
        assertEquals(Arrays.asList("showHandle", "moveAppToBack", "hideHandle"), platform.calls);
        assertFalse(controller.isFolded());
        assertTrue(events.isEmpty());

        platform.moveToBackSucceeds = true;
        assertEquals(FoldController.FoldResult.FOLDED, fold());
    }

    @Test
    public void aFailedFoldWithAPanelUpTakesNothingElseDown() {
        platform.moveToBackSucceeds = false;
        fold();
        assertEquals(0, platform.count("showPanel"));
        assertEquals(0, platform.count("hidePanel"));
    }

    @Test
    public void foldingTwiceIsANoOp() {
        foldAndClear();
        assertEquals(FoldController.FoldResult.ALREADY_FOLDED, fold());
        assertTrue(platform.calls.isEmpty());
    }

    @Test
    public void theHandleLandsOnTheDisplayItWasFoldedFrom() {
        controller.fold(4, 0.5f, 0.5f);
        assertEquals(4, platform.handleDisplay);
    }

    @Test
    public void tappingTheHandleOpensThePanel() {
        foldAndClear();
        controller.onHandleTapped();
        assertEquals(Arrays.asList("showPanel"), platform.calls);
        assertTrue(controller.isPanelOpen());
        assertEquals(Arrays.asList("panelShown"), events);
    }

    @Test
    public void tappingWithAnOpenPanelParksItAndKeepsTheHandle() {
        foldAndClear();
        controller.onHandleTapped();
        platform.calls.clear();
        controller.onHandleTapped();
        assertEquals(Arrays.asList("parkPanel"), platform.calls);
        assertFalse(controller.isPanelOpen());
        assertTrue(controller.isFolded());
    }

    @Test
    public void tappingWhenThePanelIsRefusedBringsTheAppBack() {
        foldAndClear();
        platform.panelShows = false;
        controller.onHandleTapped();
        assertEquals(Arrays.asList("showPanel", "hidePanel", "bringAppToFront"), platform.calls);
        assertFalse(controller.isPanelOpen());
        assertTrue("handle stays until the resume", controller.isFolded());
    }

    @Test
    public void tappingWhileUnfoldedDoesNothing() {
        controller.onHandleTapped();
        assertTrue(platform.calls.isEmpty());
    }

    @Test
    public void unfoldClosesThePanelFirstAndKeepsTheHandleUntilResume() {
        foldAndClear();
        controller.openPanel();
        platform.calls.clear();

        controller.unfold();
        assertEquals(Arrays.asList("hidePanel", "bringAppToFront"), platform.calls);
        assertEquals(0, platform.count("hideHandle"));
        assertTrue(controller.isFolded());

        assertFalse(controller.onActivityResumed());
        assertEquals(1, platform.count("hideHandle"));
        assertFalse(controller.isFolded());
    }

    @Test
    public void unfoldReleasesAParkedPanelToo() {
        foldAndClear();
        controller.openPanel();
        controller.parkPanel();
        platform.calls.clear();
        controller.unfold();
        assertEquals(1, platform.count("hidePanel"));
    }

    @Test
    public void unfoldReturnsToTheBuiltInDisplayWhateverScreenTheHandleIsOn() {
        controller.fold(4, 0.5f, 0.5f);
        controller.unfold();
        assertEquals(0, platform.frontDisplay);
    }

    @Test
    public void unfoldWithoutAKnownMainDisplayReturnsWhereTheHandleIs() {
        platform.mainDisplay = FoldPlatform.NO_DISPLAY;
        controller.fold(4, 0.5f, 0.5f);
        controller.unfold();
        assertEquals(4, platform.frontDisplay);
    }

    @Test
    public void anAppThatWasAlreadyInFrontHidesTheHandleImmediately() {
        foldAndClear();
        platform.appAlreadyInFront = true;
        controller.unfold();
        assertEquals(Arrays.asList("hidePanel", "bringAppToFront", "hideHandle"), platform.calls);
        assertFalse(controller.isFolded());
        assertEquals(Arrays.asList("unfolded"), events);
    }

    @Test
    public void unfoldingWhileUnfoldedTouchesNothing() {
        controller.unfold();
        assertTrue(platform.calls.isEmpty());
    }

    @Test
    public void aResumeWhileUnfoldedTouchesNothing() {
        assertFalse(controller.onActivityResumed());
        assertTrue(platform.calls.isEmpty());
    }

    @Test
    public void aResumeNobodyAskedForRefoldsWithThePanelUp() {
        foldAndClear();
        assertTrue(controller.onActivityResumed());
        assertEquals(Arrays.asList("showPanel", "moveAppToBack"), platform.calls);
        assertTrue(controller.isFolded());
        assertTrue(controller.isPanelOpen());
    }

    @Test
    public void aRefoldThatFailsSettlesAsAReturn() {
        foldAndClear();
        platform.moveToBackSucceeds = false;
        assertFalse(controller.onActivityResumed());
        assertFalse(controller.isFolded());
        assertFalse(controller.isPanelOpen());
        assertEquals(1, platform.count("hideHandle"));

        platform.calls.clear();
        assertFalse("the mode ended with the return", controller.onActivityResumed());
        assertTrue(platform.calls.isEmpty());
    }

    @Test
    public void leavingThroughUnfoldEndsTheModeSoTheResumeIsAReturn() {
        foldAndClear();
        controller.unfold();
        platform.calls.clear();
        assertFalse(controller.onActivityResumed());
        assertEquals(0, platform.count("moveAppToBack"));
    }

    @Test
    public void parkingThePanelKeepsTheModeOn() {
        foldAndClear();
        controller.openPanel();
        controller.parkPanel();
        assertTrue(controller.onActivityResumed());
    }

    @Test
    public void parkingAPanelThatIsNotOpenTouchesNothing() {
        foldAndClear();
        controller.parkPanel();
        assertTrue(platform.calls.isEmpty());
    }

    @Test
    public void thereIsNoPanelToOpenWhileUnfolded() {
        assertFalse(controller.openPanel());
        assertTrue(platform.calls.isEmpty());
    }

    @Test
    public void swappingThePanelMovesTheFoldToTheOtherDisplayAndLeavesTheAppAlone() {
        foldAndClear();
        assertTrue(controller.swapGuidePanelDisplay());
        assertEquals(4, platform.movedTo);
        assertEquals(Arrays.asList("moveToDisplay"), platform.calls);

        platform.calls.clear();
        assertTrue("symmetric", controller.swapGuidePanelDisplay());
        assertEquals(0, platform.movedTo);
    }

    @Test
    public void aSwapThatDoesNotTakeLeavesTheFoldDisplayAlone() {
        foldAndClear();
        platform.moveSucceeds = false;
        assertFalse(controller.swapGuidePanelDisplay());
        platform.moveSucceeds = true;
        controller.swapGuidePanelDisplay();
        assertEquals("still swapping from display 0", 4, platform.movedTo);
    }

    @Test
    public void aSwapWithNowhereToGoDoesNothing() {
        platform.displays = Arrays.asList(0);
        foldAndClear();
        assertFalse(controller.swapGuidePanelDisplay());
        assertTrue(platform.calls.isEmpty());
    }

    @Test
    public void aSwappedFoldStillReturnsTheAppToTheBuiltInDisplay() {
        foldAndClear();
        controller.swapGuidePanelDisplay();
        controller.unfold();
        assertEquals(0, platform.frontDisplay);
    }

    @Test
    public void swappingThePanelWhileUnfoldedDoesNothing() {
        assertFalse(controller.swapGuidePanelDisplay());
        assertTrue(platform.calls.isEmpty());
    }

    @Test
    public void swappingTheAppRelaunchesItOnTheOtherDisplay() {
        assertTrue(controller.swapAppDisplay(0));
        assertEquals(4, platform.frontDisplay);
        assertTrue(controller.swapAppDisplay(4));
        assertEquals(0, platform.frontDisplay);
    }

    @Test
    public void swappingTheAppSaysNoOnAOneScreenDevice() {
        platform.displays = Arrays.asList(0);
        assertFalse(controller.swapAppDisplay(0));
        assertFalse(controller.canSwapFrom(0));
        assertTrue(platform.calls.isEmpty());
    }

    @Test
    public void swappingTheAppIsRefusedWhileFolded() {
        foldAndClear();
        assertFalse(controller.swapAppDisplay(0));
        assertTrue(platform.calls.isEmpty());
        assertTrue(controller.isFolded());
    }

    @Test
    public void forceUnfoldWhileFoldedAsksTheAppBackAndKeepsTheHandleUntilResume() {
        foldAndClear();
        controller.forceUnfold();
        assertEquals(Arrays.asList("hidePanel", "bringAppToFront"), platform.calls);
        assertTrue(controller.isFolded());
        assertFalse("the mode is off, so no refold", controller.onActivityResumed());
    }

    @Test
    public void forceUnfoldWhileFoldedWithTheAppAlreadyInFrontSettlesImmediately() {
        foldAndClear();
        platform.appAlreadyInFront = true;
        controller.forceUnfold();
        assertFalse(controller.isFolded());
        assertEquals(1, platform.count("hideHandle"));
    }

    @Test
    public void forceUnfoldWhileUnfoldedSweepsAStrayHandle() {
        controller.forceUnfold();
        assertEquals(Arrays.asList("hidePanel", "hideHandle"), platform.calls);
        assertEquals(0, platform.count("bringAppToFront"));
    }
}
